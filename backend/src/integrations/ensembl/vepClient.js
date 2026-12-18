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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class EnsemblVepClient {
  constructor({
    fetchImpl = globalThis.fetch,
    batchSize = 200,
    timeoutMs = 10000,
    maxRetries = 2,
    retryDelayMs = 500,
    cacheFilePath = null,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.batchSize = batchSize;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.retryDelayMs = retryDelayMs;
    this.cacheFilePath = cacheFilePath;
    this.cache = new Map();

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

  async _postBatch(baseUrl, variants) {
    const url = `${baseUrl}/vep/human/region?hgvs=1&domains=1&canonical=1&SIFT=b&PolyPhen=b`;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new globalThis.AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ variants }),
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (res.status === 429 && attempt < this.maxRetries) {
          const retryAfterSec = Number(res.headers?.get?.('retry-after'));
          const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : this.retryDelayMs * (attempt + 1);
          await sleep(waitMs);
          continue;
        }

        if (res.status >= 500 && attempt < this.maxRetries) {
          await sleep(this.retryDelayMs * (attempt + 1));
          continue;
        }

        if (!res.ok) {
          const err = new Error(`Ensembl VEP request failed with HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }

        const data = await res.json();
        return Array.isArray(data) ? data : [];
      } catch (err) {
        clearTimeout(timer);
        const isLast = attempt >= this.maxRetries;
        if (isLast) throw err;
        await sleep(this.retryDelayMs * (attempt + 1));
      }
    }

    return [];
  }

  /**
   * Annotate an array of normalized mutations for a given genomeBuild.
   * Returns Map<mutationId, { vepRecord: object | null, source: 'ensembl_vep' | 'cache' | 'unavailable' }>.
   */
  async annotateMutations(mutations, genomeBuild = 'GRCh38') {
    const baseUrl = getEnsemblBaseUrl(genomeBuild);
    const results = new Map();
    const uncached = [];

    for (const mut of mutations) {
      const normalized = { ...mut, genomeBuild: mut.genomeBuild || genomeBuild };
      const key = buildVariantCacheKey(normalized);
      if (this.cache.has(key)) {
        results.set(mut.mutationId, { vepRecord: this.cache.get(key), source: 'cache' });
      } else {
        uncached.push({ mut: normalized, key });
      }
    }

    for (let i = 0; i < uncached.length; i += this.batchSize) {
      const chunk = uncached.slice(i, i + this.batchSize);
      const variantLines = chunk.map((item) => formatVepRegionVariant(item.mut));

      try {
        const vepArray = await this._postBatch(baseUrl, variantLines);
        const byId = new Map();
        for (const rec of vepArray) {
          if (rec?.id) byId.set(rec.id, rec);
        }

        for (const item of chunk) {
          const record = byId.get(item.mut.mutationId) ?? null;
          if (record) {
            this.cache.set(item.key, record);
          }
          results.set(item.mut.mutationId, {
            vepRecord: record,
            source: record ? 'ensembl_vep' : 'unavailable',
          });
        }
      } catch {
        for (const item of chunk) {
          results.set(item.mut.mutationId, { vepRecord: null, source: 'unavailable' });
        }
      }
    }

    if (uncached.length > 0) {
      this._persistDiskCache();
    }

    return results;
  }
}
