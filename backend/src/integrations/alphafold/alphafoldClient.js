import { requestJson, BoundedCache } from '../../clients/http.js';
const ALPHAFOLD_API_BASE = 'https://alphafold.ebi.ac.uk/api/prediction';

export class AlphaFoldClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new BoundedCache();
  }

  async fetchPrediction(uniprotAccession, {signal}={}) {
    const clean = String(uniprotAccession ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const url = `${ALPHAFOLD_API_BASE}/${encodeURIComponent(clean)}`;
    {
      let raw;
      try { raw=await requestJson(url,{provider:'AlphaFold',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,retries:1,signal,headers:{Accept:'application/json'}}); }
      catch(error) { if(error.status===404)return null;throw error; }
      const original = Array.isArray(raw) ? raw[0] : raw;
      const entry=original?{...original,entryId:original.modelEntityId??original.entryId,uniprotStart:original.sequenceStart??original.uniprotStart,uniprotEnd:original.sequenceEnd??original.uniprotEnd}:null;
      if (!entry?.entryId || (!entry.cifUrl && !entry.pdbUrl)) return null;

      const normalized = {
        source: 'alphafold',
        structureId: entry.entryId,
        format: entry.cifUrl ? 'mmcif' : 'pdb',
        structureUrl: entry.cifUrl ?? entry.pdbUrl ?? null,
        method: entry.latestVersion ? `AlphaFold v${entry.latestVersion}` : 'AlphaFold',
        resolutionAngstrom: null,
        meanPlddt: entry.globalMetricValue != null ? Number(entry.globalMetricValue) : null,
        coverageStart: entry.uniprotStart != null ? Number(entry.uniprotStart) : 1,
        coverageEnd: entry.uniprotEnd != null ? Number(entry.uniprotEnd) : null,
      };

      this.cache.set(clean, normalized);
      return normalized;
    }
  }
}
