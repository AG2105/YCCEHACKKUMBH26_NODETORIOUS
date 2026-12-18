import { UniProtClient } from '../uniprot/uniprotClient.js';
import { requestJson, BoundedCache } from '../../clients/http.js';
const STRING_API_BASE = 'https://string-db.org/api/json';

function toIntScore(val) {
  if (val == null || !Number.isFinite(Number(val))) return null;
  const num = Number(val);
  return num <= 1 ? Math.round(num * 1000) : Math.round(num);
}

export class StringClient {
  constructor({
    fetchImpl = globalThis.fetch,
    timeoutMs = 10000,
    speciesTaxonId = 9606,
    callerIdentity = 'med03_genomics_backend',
    uniprotClient,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.uniprotClient=uniprotClient??new UniProtClient({fetchImpl,timeoutMs});
    this.timeoutMs = timeoutMs;
    this.speciesTaxonId = speciesTaxonId;
    this.callerIdentity = callerIdentity;
    this.cache = new BoundedCache();
  }

  async fetchNetwork(genes, { minScore = 700, addNodes = 0, signal } = {}) {
    const cleanGenes = [...new Set(genes.map((g) => String(g).trim().toUpperCase()).filter(Boolean))];
    if (cleanGenes.length === 0) {
      return { nodes: [], edges: [] };
    }

    const cacheKey = `${cleanGenes.slice().sort().join(',')}:${minScore}:${addNodes}`;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }

    const params = new globalThis.URLSearchParams({
      identifiers: cleanGenes.join('\r'),
      species: String(this.speciesTaxonId),
      required_score: String(minScore),
      add_nodes: String(addNodes),
      caller_identity: this.callerIdentity,
    });

    const url = `${STRING_API_BASE}/network?${params.toString()}`;
    {
      let raw;
      try { raw=await requestJson(url,{provider:'STRING',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,retries:1,signal,headers:{Accept:'application/json'}}); }
      catch(error) { if(error.status===404)return null;throw error; }
      if(!Array.isArray(raw))throw new Error('Invalid STRING response');
      const normalized = this._normalizeNetwork(raw, minScore);
      if(normalized.nodes.length>100)throw new Error('STRING network node limit exceeded');
      for(const node of normalized.nodes){
        try{const protein=await this.uniprotClient.fetchByGeneSymbol(node.geneSymbol,{signal});
          node.uniprotId=protein?.uniprotAccession??null;
          const mapping=protein?.ensemblMappings?.find(m=>m.proteinId===node.ensemblProteinId);
          node.ensemblGeneId=mapping?.geneId??null;node.mappingStatus=mapping?'resolved':'unresolved';
        }catch{signal?.throwIfAborted();node.mappingStatus='provider_unavailable';}
      }
      this.cache.set(cacheKey, normalized);
      return normalized;
    }
  }

  _normalizeNetwork(items, minScore) {
    const nodeMap = new Map();
    const edges = [];
    const seenPairs = new Set();

    for (const item of items) {
      const geneA = item.preferredName_A?.trim();
      const geneB = item.preferredName_B?.trim();
      const combinedScore = toIntScore(item.score);

      if (!geneA || !geneB || geneA === geneB) continue;
      if (combinedScore == null || combinedScore < minScore) continue;

      if (!nodeMap.has(geneA)) {
        nodeMap.set(geneA, {
          geneSymbol: geneA,
          stringId: item.stringId_A ?? null,
          uniprotId: null,
          ensemblGeneId: null,
          ensemblProteinId: /^9606\.ENSP[0-9]+$/.test(item.stringId_A??'') ? item.stringId_A.slice(5) : null,
        });
      }
      if (!nodeMap.has(geneB)) {
        nodeMap.set(geneB, {
          geneSymbol: geneB,
          stringId: item.stringId_B ?? null,
          uniprotId: null,
          ensemblGeneId: null,
          ensemblProteinId: /^9606\.ENSP[0-9]+$/.test(item.stringId_B??'') ? item.stringId_B.slice(5) : null,
        });
      }

      const [sourceGene, targetGene] = geneA < geneB ? [geneA, geneB] : [geneB, geneA];
      const pairKey = `${sourceGene}\0${targetGene}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      edges.push({
        sourceGene,
        targetGene,
        combinedScore,
        normalizedWeight: Number((combinedScore / 1000).toFixed(4)),
        experimentalScore: toIntScore(item.escore),
        databaseScore: toIntScore(item.dscore),
      });
    }

    return {
      nodes: Array.from(nodeMap.values()).sort((a, b) => a.geneSymbol.localeCompare(b.geneSymbol)),
      edges,
    };
  }
}
