const REACTOME_API_BASE = 'https://reactome.org/ContentService';

export class ReactomeClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.geneCache = new Map();
    this.pathwayCache = new Map();
  }

  async _getJson(url) {
    const controller = new globalThis.AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`Reactome API failed with HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  async fetchPathwaysForGene(geneSymbol) {
    const clean = String(geneSymbol ?? '').trim().toUpperCase();
    if (!clean) return [];

    if (this.geneCache.has(clean)) {
      return this.geneCache.get(clean);
    }

    const url = `${REACTOME_API_BASE}/data/mapping/HGNC/${encodeURIComponent(clean)}/pathways?species=9606`;
    const raw = await this._getJson(url);
    const pathways = Array.isArray(raw)
      ? raw
          .filter((p) => p?.stId?.startsWith('R-HSA-'))
          .map((p) => ({
            pathwayId: p.stId,
            name: p.displayName ?? p.name ?? p.stId,
            topLevelPathwayId: p.stId,
            topLevelPathwayName: p.displayName ?? p.name ?? null,
            parentPathwayIds: [],
            genes: [clean],
          }))
      : [];

    this.geneCache.set(clean, pathways);
    return pathways;
  }

  async fetchPathwayById(pathwayId) {
    const clean = String(pathwayId ?? '').trim();
    if (!clean) return null;

    if (this.pathwayCache.has(clean)) {
      return this.pathwayCache.get(clean);
    }

    const url = `${REACTOME_API_BASE}/data/query/${encodeURIComponent(clean)}`;
    const raw = await this._getJson(url);
    if (!raw || !raw.stId) return null;

    const normalized = {
      pathwayId: raw.stId,
      name: raw.displayName ?? raw.name?.[0] ?? raw.stId,
      topLevelPathwayId: raw.stId,
      topLevelPathwayName: raw.displayName ?? null,
      parentPathwayIds: [],
      genes: [],
    };

    this.pathwayCache.set(clean, normalized);
    return normalized;
  }
}
