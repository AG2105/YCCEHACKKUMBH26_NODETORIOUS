import { requestJson, BoundedCache } from '../../clients/http.js';
import fs from 'node:fs';
import path from 'node:path';

const ENSEMBL_ENDPOINTS = {
  GRCh38: 'https://rest.ensembl.org',
  GRCh37: 'https://grch37.rest.ensembl.org',
};

export function normalizeChromosome(chromosome) {
  const raw = String(chromosome ?? '').trim();
  const stripped = raw.replace(/^chr/i, '');
  return stripped.toUpperCase() === 'M' ? 'MT' : stripped;
}

export function getEnsemblBaseUrl(genomeBuild) {
  const url = ENSEMBL_ENDPOINTS[genomeBuild];
  if (!url) {
    const err = new Error(`Unsupported genomeBuild "${genomeBuild}". Expected GRCh38 or GRCh37.`);
    err.status = 400;
    err.code = 'UNSUPPORTED_INPUT';
    throw err;
  }
  return url;
}

export function buildVariantCacheKey(mutation) {
  const build = mutation.genomeBuild || 'GRCh38';
  const chrom = normalizeChromosome(mutation.chromosome);
  const pos = Number(mutation.position);
  const ref = String(mutation.referenceAllele).toUpperCase();
  const alt = String(mutation.alternateAllele).toUpperCase();
  return `${build}:${chrom}:${pos}:${ref}:${alt}`;
}

/**
 * Format a normalized somatic mutation into an Ensembl VEP region line:
 * "<chr> <start> <end> <ref>/<alt> + <mutationId>"
 */
export function formatVepRegionVariant(mutation) {
  const chrom = normalizeChromosome(mutation.chromosome);
  const pos = Number(mutation.position);
  const ref = String(mutation.referenceAllele).toUpperCase();
  const alt = String(mutation.alternateAllele).toUpperCase();

  let start = pos;
  let end = pos + ref.length - 1;
  let alleleString = `${ref}/${alt}`;

  if (ref.length > alt.length && ref.startsWith(alt)) {
    // VCF-style deletion with anchor base
    const deleted = ref.slice(alt.length);
    start = pos + alt.length;
    end = pos + ref.length - 1;
    alleleString = `${deleted}/-`;
  } else if (alt.length > ref.length && alt.startsWith(ref)) {
    // VCF-style insertion with anchor base
    const inserted = alt.slice(ref.length);
    start = pos + ref.length;
    end = pos + ref.length - 1;
    alleleString = `-/${inserted}`;
  }

  return `${chrom} ${start} ${end} ${alleleString} + ${mutation.mutationId}`;
}

export class EnsemblVepClient {
  constructor({
    fetchImpl = globalThis.fetch,
    batchSize = 50,
    timeoutMs = 25000,
    maxRetries = 1,
    retryDelayMs = 500,
    concurrency = 2,
    cacheFilePath = null,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.batchSize = batchSize;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.retryDelayMs = retryDelayMs;
    this.concurrency = Math.max(1, Math.min(4, concurrency));
    this.cacheFilePath = cacheFilePath;
    this.cache = new BoundedCache(10000);

    if (this.cacheFilePath) {
      this._loadDiskCache();
    }
  }

  _loadDiskCache() {
    try {
      if (fs.existsSync(this.cacheFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.cacheFilePath, 'utf8'));
        for (const [k, v] of Object.entries(parsed)) {
          this.cache.set(k, v);
        }
      }
    } catch {
      // Corrupt or unreadable cache should not block startup
    }
  }

  _persistDiskCache() {
    if (!this.cacheFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.cacheFilePath), { recursive: true });
      const obj = Object.fromEntries(this.cache.entries());
      fs.writeFileSync(this.cacheFilePath, JSON.stringify(obj), 'utf8');
    } catch {
      // Best-effort disk cache persistence
    }
  }

  getCacheStats() {
    return { entries: this.cache.size, diskBacked: Boolean(this.cacheFilePath) };
  }

  async _postBatch(baseUrl,variants,signal) {
    const data=await requestJson(`${baseUrl}/vep/human/region?hgvs=1&domains=1&canonical=1&SIFT=b&PolyPhen=b`,{provider:'Ensembl',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,retries:this.maxRetries,signal,method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({variants})});
    if(!Array.isArray(data))throw new Error('Invalid Ensembl response');return data;
  }

  /**
   * Annotate an array of normalized mutations for a given genomeBuild.
   * Returns Map<mutationId, { vepRecord: object | null, source: 'ensembl_vep' | 'cache' | 'unavailable' }>.
   */
  async annotateMutations(mutations, genomeBuild = 'GRCh38', {signal}={}) {
    const baseUrl = getEnsemblBaseUrl(genomeBuild);
    const results = new Map();
    const uncached = [];
    const uncachedByKey = new Map();

    for (const mut of mutations) {
      const normalized = { ...mut, genomeBuild: mut.genomeBuild || genomeBuild };
      const key = buildVariantCacheKey(normalized);
      if (this.cache.has(key)) {
        results.set(mut.mutationId, { vepRecord: this.cache.get(key), source: 'cache' });
      } else {
        const existing = uncachedByKey.get(key);
        if (existing) {
          existing.mutationIds.push(mut.mutationId);
        } else {
          const entry = { mut: normalized, key, mutationIds: [mut.mutationId] };
          uncachedByKey.set(key, entry);
          uncached.push(entry);
        }
      }
    }

    const chunks = [];
    for (let i = 0; i < uncached.length; i += this.batchSize) {
      chunks.push(uncached.slice(i, i + this.batchSize));
    }

    let nextChunk = 0;
    await Promise.all(
      Array.from({ length: Math.min(this.concurrency, chunks.length) }, async () => {
        while (nextChunk < chunks.length) {
          signal?.throwIfAborted();
          const chunk = chunks[nextChunk++];
          const variantLines = chunk.map((item,index) => formatVepRegionVariant({...item.mut,mutationId:`variant_${index}`}));

          try {
            const vepArray = await this._postBatch(baseUrl, variantLines,signal);
            const byId = new Map();
            for (const rec of vepArray) {
              if (rec?.id) byId.set(rec.id, rec);
            }

            for (const [index,item] of chunk.entries()) {
              const record = byId.get(`variant_${index}`) ?? null;
              if (record) {
                this.cache.set(item.key, record);
              }
              const outcome = {
                vepRecord: record,
                source: record ? 'ensembl_vep' : 'unavailable',
              };
              for (const mutationId of item.mutationIds) {
                results.set(mutationId, outcome);
              }
            }
          } catch {
            signal?.throwIfAborted();
            for (const item of chunk) {
              for (const mutationId of item.mutationIds) {
                results.set(mutationId, { vepRecord: null, source: 'unavailable' });
              }
            }
          }
        }
      })
    );

    if (uncached.length > 0) {
      this._persistDiskCache();
    }

    return results;
  }
}
