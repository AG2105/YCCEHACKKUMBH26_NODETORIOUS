import { requestJson, BoundedCache } from '../../clients/http.js';
const RCSB_API_BASE = 'https://data.rcsb.org/rest/v1/core/entry';

export class PdbClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new BoundedCache();
  }

  async fetchEntry(pdbId, {signal}={}) {
    const clean = String(pdbId ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const url = `${RCSB_API_BASE}/${encodeURIComponent(clean)}`;
    {
      let raw;
      try { raw=await requestJson(url,{provider:'RCSB',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,retries:1,signal,headers:{Accept:'application/json'}}); }
      catch(error) { if(error.status===404)return null;throw error; }
      if(!Array.isArray(raw?.exptl)||!raw.exptl[0]?.method)throw new Error('Invalid RCSB response');
      const method = raw.exptl[0].method;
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
    }
  }

  async fetchTopEntriesWithStatus(pdbIds = [], limit = 3) {
    const subset=pdbIds.slice(0,Math.min(limit,3));
    const outcomes=await Promise.allSettled(subset.map(id=>this.fetchEntry(id)));
    const structures=outcomes.filter(r=>r.status==='fulfilled'&&r.value).map(r=>r.value);
    const failures=outcomes.filter(r=>r.status==='rejected').length;
    return {structures,availability:failures?(structures.length?'partial':'unavailable'):structures.length?'available':'no_structures'};
  }
  async fetchTopEntries(pdbIds = [], limit = 3) { return (await this.fetchTopEntriesWithStatus(pdbIds,limit)).structures; }
}
