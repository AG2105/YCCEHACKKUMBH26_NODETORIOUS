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
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.speciesTaxonId = speciesTaxonId;
    this.callerIdentity = callerIdentity;
    this.cache = new Map();
  }

  async fetchNetwork(genes, { minScore = 700, addNodes = 0 } = {}) {
    const cleanGenes = [...new Set(genes.map((g) => String(g).trim().toUpperCase()).filter(Boolean))];
    if (cleanGenes.length === 0) {
      return { nodes: [], edges: [] };
    }

    const cacheKey = `${cleanGenes.slice().sort().join(',')}:${minScore}:${addNodes}`;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }

    const params = new globalThis.URLSearchParams({
      identifiers: cleanGenes.join('%0d'),
      species: String(this.speciesTaxonId),
      required_score: String(minScore),
      add_nodes: String(addNodes),
      caller_identity: this.callerIdentity,
    });

    const url = `${STRING_API_BASE}/network?${params.toString()}`;
    const controller = new globalThis.AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok) {
        const err = new Error(`STRING API failed with HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      const raw = await res.json();
      const normalized = this._normalizeNetwork(Array.isArray(raw) ? raw : [], minScore);
      this.cache.set(cacheKey, normalized);
      return normalized;
    } catch (err) {
      clearTimeout(timer);
      throw err;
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
          ensemblGeneId: item.stringId_A?.startsWith('9606.') ? item.stringId_A.slice(5) : null,
        });
      }
      if (!nodeMap.has(geneB)) {
        nodeMap.set(geneB, {
          geneSymbol: geneB,
          stringId: item.stringId_B ?? null,
          uniprotId: null,
          ensemblGeneId: item.stringId_B?.startsWith('9606.') ? item.stringId_B.slice(5) : null,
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
