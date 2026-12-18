import { requestJson, BoundedCache } from '../../clients/http.js';
import { UniProtClient } from '../uniprot/uniprotClient.js';
const REACTOME_API_BASE = 'https://reactome.org/ContentService';

export class ReactomeClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000, uniprotClient } = {}) {
    this.fetchImpl = fetchImpl;
    this.uniprotClient=uniprotClient??new UniProtClient({fetchImpl,timeoutMs});
    this.timeoutMs = timeoutMs;
    this.geneCache = new BoundedCache();
    this.pathwayCache = new BoundedCache();
  }

  async _getJson(url,signal) { return requestJson(url,{provider:'Reactome',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,signal,retries:1,headers:{Accept:'application/json'}}); }

  async fetchPathwaysForGene(geneSymbol,{signal}={}) {
    const clean = String(geneSymbol ?? '').trim().toUpperCase();
    if (!clean) return [];

    if (this.geneCache.has(clean)) {
      return this.geneCache.get(clean);
    }

    const protein=await this.uniprotClient.fetchByGeneSymbol(clean,{signal});
    if(!protein?.uniprotAccession)throw new Error('UniProt gene mapping unavailable');
    const url = `${REACTOME_API_BASE}/data/mapping/UniProt/${encodeURIComponent(protein.uniprotAccession)}/pathways?species=9606`;
    const raw = await this._getJson(url,signal);
    if(!Array.isArray(raw))throw new Error('Invalid Reactome mapping response');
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
