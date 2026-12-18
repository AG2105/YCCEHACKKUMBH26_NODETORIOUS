const RCSB_API_BASE = 'https://data.rcsb.org/rest/v1/core/entry';

export class PdbClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();
  }

  async fetchEntry(pdbId) {
    const clean = String(pdbId ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const url = `${RCSB_API_BASE}/${encodeURIComponent(clean)}`;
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
        const err = new Error(`RCSB PDB API failed with HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      const raw = await res.json();
      const method = raw.exptl?.[0]?.method ?? null;
      const rawRes = raw.rcsb_entry_info?.resolution_combined?.[0];
      const resolutionAngstrom = rawRes != null && Number.isFinite(Number(rawRes)) ? Number(rawRes) : null;

      const normalized = {
        source: 'rcsb_pdb',
        structureId: clean,
        format: 'mmcif',
        structureUrl: `https://files.rcsb.org/download/${clean}.cif`,
        method,
        resolutionAngstrom,
        meanPlddt: null,
        coverageStart: null,
        coverageEnd: null,
      };

      this.cache.set(clean, normalized);
      return normalized;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  async fetchTopEntries(pdbIds = [], limit = 3) {
    const subset = pdbIds.slice(0, limit);
    const settled = await Promise.all(subset.map((id) => this.fetchEntry(id).catch(() => null)));
    return settled.filter(Boolean);
  }
}
