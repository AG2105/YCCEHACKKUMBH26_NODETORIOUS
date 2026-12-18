const ALPHAFOLD_API_BASE = 'https://alphafold.ebi.ac.uk/api/prediction';

export class AlphaFoldClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();
  }

  async fetchPrediction(uniprotAccession) {
    const clean = String(uniprotAccession ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const url = `${ALPHAFOLD_API_BASE}/${encodeURIComponent(clean)}`;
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
        const err = new Error(`AlphaFold DB API failed with HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      const raw = await res.json();
      const entry = Array.isArray(raw) ? raw[0] : raw;
      if (!entry?.entryId) return null;

      const normalized = {
        source: 'alphafold',
        structureId: entry.entryId,
        format: entry.cifUrl ? 'mmcif' : 'pdb',
        structureUrl: entry.cifUrl ?? entry.pdbUrl ?? `https://alphafold.ebi.ac.uk/files/${entry.entryId}-model_v4.cif`,
        method: entry.latestVersion ? `AlphaFold v${entry.latestVersion}` : 'AlphaFold',
        resolutionAngstrom: null,
        meanPlddt: entry.globalMetricValue != null ? Number(entry.globalMetricValue) : null,
        coverageStart: entry.uniprotStart != null ? Number(entry.uniprotStart) : 1,
        coverageEnd: entry.uniprotEnd != null ? Number(entry.uniprotEnd) : null,
      };

      this.cache.set(clean, normalized);
      return normalized;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }
}
