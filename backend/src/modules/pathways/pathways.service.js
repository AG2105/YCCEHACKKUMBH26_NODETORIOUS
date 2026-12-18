import { NetworkStore } from './networkStore.js';
import { StringClient } from '../../integrations/string/stringClient.js';
import { ReactomeClient } from '../../integrations/reactome/reactomeClient.js';

export class PathwaysService {
  constructor({
    networkStore = new NetworkStore(),
    stringClient = new StringClient(),
    reactomeClient = new ReactomeClient(),
  } = {}) {
    this.networkStore = networkStore;
    this.stringClient = stringClient;
    this.reactomeClient = reactomeClient;
  }

  getManifest() {
    return this.networkStore.getManifest();
  }

  async getSubnetworkForGenes(genes, { minScore = 700, expandNeighbors = true } = {}) {
    const cleanGenes = [...new Set(genes.map((g) => String(g).trim().toUpperCase()).filter(Boolean))];
    if (cleanGenes.length === 0) {
      return {
        contractVersion: '1.0.0',
        datasetVersion: 'empty',
        speciesTaxonId: 9606,
        minCombinedScore: minScore,
        generatedAt: new Date().toISOString(),
        nodes: [],
        edges: [],
        geneToPathways: {},
        pathways: [],
      };
    }

    const offline = this.networkStore.extractSubnetwork(cleanGenes, { minScore, expandNeighbors });
    if (offline) {
      return offline;
    }

    // Live fallback when offline reference snapshot is not built yet
    const [network, pathwayLists] = await Promise.all([
      this.stringClient.fetchNetwork(cleanGenes, {
        minScore,
        addNodes: expandNeighbors ? 5 : 0,
      }).catch(() => ({ nodes: [], edges: [] })),
      Promise.all(
        cleanGenes.map(async (g) => [
          g,
          await this.reactomeClient.fetchPathwaysForGene(g).catch(() => []),
        ])
      ),
    ]);

    const nodeMap = new Map(network.nodes.map((n) => [n.geneSymbol.toUpperCase(), n]));
    for (const g of cleanGenes) {
      if (!nodeMap.has(g)) {
        nodeMap.set(g, { geneSymbol: g, stringId: null, uniprotId: null, ensemblGeneId: null });
      }
    }

    const geneToPathways = {};
    const pathwayMap = new Map();

    for (const [gene, list] of pathwayLists) {
      if (list.length > 0) {
        geneToPathways[gene] = list.map((p) => p.pathwayId);
        for (const p of list) {
          if (!pathwayMap.has(p.pathwayId)) {
            pathwayMap.set(p.pathwayId, { ...p, genes: [gene] });
          } else {
            const existing = pathwayMap.get(p.pathwayId);
            if (!existing.genes.includes(gene)) existing.genes.push(gene);
          }
        }
      }
    }

    return {
      contractVersion: '1.0.0',
      datasetVersion: 'live-string-reactome-fallback',
      speciesTaxonId: 9606,
      minCombinedScore: minScore,
      generatedAt: new Date().toISOString(),
      nodes: Array.from(nodeMap.values()).sort((a, b) => a.geneSymbol.localeCompare(b.geneSymbol)),
      edges: network.edges,
      geneToPathways,
      pathways: Array.from(pathwayMap.values()),
    };
  }

  async getGenePathways(geneSymbol, { minScore = 700 } = {}) {
    const clean = String(geneSymbol ?? '').trim().toUpperCase();
    if (!clean) {
      const err = new Error('geneSymbol is required');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    if (this.networkStore.ensureLoaded()) {
      return {
        geneSymbol: clean,
        source: 'offline_reference',
        pathways: this.networkStore.getGenePathways(clean),
        neighbors: this.networkStore.getGeneNeighbors(clean, minScore),
      };
    }

    const [pathways, network] = await Promise.all([
      this.reactomeClient.fetchPathwaysForGene(clean).catch(() => []),
      this.stringClient.fetchNetwork([clean], { minScore, addNodes: 10 }).catch(() => ({
        nodes: [],
        edges: [],
      })),
    ]);

    const neighbors = network.edges
      .map((e) => ({
        geneSymbol: e.sourceGene.toUpperCase() === clean ? e.targetGene : e.sourceGene,
        combinedScore: e.combinedScore,
        normalizedWeight: e.normalizedWeight,
      }))
      .sort((a, b) => b.combinedScore - a.combinedScore);

    return {
      geneSymbol: clean,
      source: 'live_api_fallback',
      pathways,
      neighbors,
    };
  }

  async getPathwayDetails(pathwayId) {
    const clean = String(pathwayId ?? '').trim();
    const offline = this.networkStore.getPathway(clean);
    if (offline) {
      return { ...offline, source: 'offline_reference' };
    }

    const live = await this.reactomeClient.fetchPathwayById(clean).catch(() => null);
    if (!live) {
      const err = new Error(`Pathway "${clean}" not found`);
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    return { ...live, source: 'live_api_fallback' };
  }
}
