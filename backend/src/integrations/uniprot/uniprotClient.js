const UNIPROT_API_BASE = 'https://rest.uniprot.org/uniprotkb';

const DOMAIN_FEATURE_TYPES = new Set(['Domain', 'Region', 'Zinc finger', 'Motif', 'Active site', 'Binding site']);

export class UniProtClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();
  }

  async fetchByGeneSymbol(geneSymbol) {
    const clean = String(geneSymbol ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const params = new globalThis.URLSearchParams({
      query: `(gene_exact:${clean}) AND (organism_id:9606) AND (reviewed:true)`,
      format: 'json',
      size: '1',
    });

    const url = `${UNIPROT_API_BASE}/search?${params.toString()}`;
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
        const err = new Error(`UniProt API failed with HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      const data = await res.json();
      const entry = Array.isArray(data?.results) ? data.results[0] : null;
      if (!entry) return null;

      const normalized = this._normalizeEntry(entry, clean);
      this.cache.set(clean, normalized);
      return normalized;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  _normalizeEntry(entry, geneSymbol) {
    const uniprotAccession = entry.primaryAccession ?? null;
    const proteinName =
      entry.proteinDescription?.recommendedName?.fullName?.value ??
      entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
      null;

    const sequence = entry.sequence?.value ?? null;
    const sequenceLength = entry.sequence?.length ?? (sequence ? sequence.length : null);

    const domains = [];
    for (const feat of entry.features ?? []) {
      if (!DOMAIN_FEATURE_TYPES.has(feat.type)) continue;
      const start = Number(feat.location?.start?.value);
      const end = Number(feat.location?.end?.value);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) continue;

      domains.push({
        name: feat.description || feat.type,
        start,
        end,
        source: `UniProt/${feat.type}`,
        description: feat.description ?? null,
      });
    }

    const pdbIds = [];
    for (const xref of entry.uniProtKBCrossReferences ?? []) {
      if (xref.database === 'PDB' && xref.id) {
        pdbIds.push(xref.id);
      }
    }

    return {
      geneSymbol,
      uniprotAccession,
      proteinName,
      sequenceLength,
      sequence,
      domains,
      pdbIds: [...new Set(pdbIds)],
    };
  }
}
