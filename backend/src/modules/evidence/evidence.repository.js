import { readFile } from 'node:fs/promises';
import { CivicClient, CivicError } from '../../integrations/civic/civic.client.js';
import { mapBundle } from '../../integrations/civic/civic.mapper.js';
import { normalizeVariantName, selectVariants } from './evidence.matcher.js';
import { snapshotSchema } from './evidence.schema.js';

export class EvidenceRepository {
  constructor({ client = new CivicClient(), snapshot = null,
    offline = process.env.CIVIC_OFFLINE === 'true', ttlMs = 3600000, maxEntries = 1000 } = {}) {
    Object.assign(this, { client, offline, ttlMs, maxEntries });
    this.snapshot = snapshot ? snapshotSchema.parse(snapshot) : null;
    this.cache = new Map();
    this.pending = new Map();
  }

  static async fromEnvironment() {
    const snapshot = process.env.CIVIC_SNAPSHOT_PATH
      ? JSON.parse(await readFile(process.env.CIVIC_SNAPSHOT_PATH, 'utf8')) : null;
    return new EvidenceRepository({ snapshot });
  }

  snapshotResult(mutation, mode) {
    const candidates = selectVariants((this.snapshot?.bundles ?? []).map(({ variant }) => ({
      ...variant, variantAliases: variant.aliases, feature: { name: variant.gene },
    })), mutation);
    const unique = [...new Map(candidates.map((variant) => [variant.id, variant])).values()];
    if (unique.length > 1) return { kind: 'ambiguous_variant', candidates: unique };
    if (!unique.length) return { kind: 'snapshot_miss', candidates: [] };
    const bundle = this.snapshot.bundles.find(({ variant }) => variant.id === unique[0].id);
    return { kind: 'resolved', bundle, mode };
  }

  async live(mutation,options={}) {
    const candidates = selectVariants(await this.client.findVariants({
      gene: mutation.gene, name: normalizeVariantName(mutation.proteinChange),
      civicVariantId: mutation.civicVariantId,
    },options), mutation);
    const unique = [...new Map(candidates.map((variant) => [variant.id, variant])).values()];
    if (!unique.length) return { kind: 'variant_not_found', candidates: [] };
    if (unique.length > 1) return { kind: 'ambiguous_variant', candidates: unique };
    const variant = unique[0];
    const bundle = mapBundle(variant, await this.client.getRecords(variant.id,options));
    return { kind: 'resolved', bundle, mode: 'live' };
  }

  async resolve(mutation,{signal}={}) {
    signal?.throwIfAborted();
    if (this.offline) return this.snapshotResult(mutation, 'snapshot');
    const key = JSON.stringify([mutation.gene, mutation.civicVariantId ?? null,
      mutation.civicVariantId ? null : normalizeVariantName(mutation.proteinChange)]);
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return { ...cached.result, mode: 'memory_cache' };
    if (cached) this.cache.delete(key);

    let pending = this.pending.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          const result = await this.live(mutation, {});
          if (result.kind === 'resolved') {
            if (this.cache.size >= this.maxEntries) this.cache.delete(this.cache.keys().next().value);
            this.cache.set(key, { result, expires: Date.now() + this.ttlMs });
          }
          return result;
        } catch (error) {
          if (!(error instanceof CivicError)) throw error;
          const fallback = this.snapshotResult(mutation, 'snapshot_fallback');
          if (fallback.kind === 'resolved') return { ...fallback, warning: error.code };
          // A missing snapshot entry must never hide an upstream failure.
          throw error;
        } finally {
          this.pending.delete(key);
        }
      })();
      this.pending.set(key, pending);
    }

    if (!signal) return pending;
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(signal.reason instanceof Error ? signal.reason : new globalThis.DOMException('Aborted', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      pending.then(
        (val) => {
          signal.removeEventListener('abort', onAbort);
          resolve(val);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  }

  exportSnapshot() {
    return snapshotSchema.parse({
      schemaVersion: '1.0.0', source: 'CIViC', createdAt: new Date().toISOString(),
      bundles: [...new Map([...this.cache.values()].map(({ result }) =>
        [result.bundle.variant.id, result.bundle])).values()],
    });
  }
}
