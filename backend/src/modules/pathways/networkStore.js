import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SNAPSHOT_PATH = path.resolve(
  __dirname,
  '../../../../reference/networks/generated/string-reactome-human.v1.json'
);

export class NetworkStore {
  constructor({ snapshotPath = DEFAULT_SNAPSHOT_PATH, snapshot = null } = {}) {
    this.snapshotPath = snapshotPath;
    this.loaded = false;
    this.datasetVersion = null;
    this.minCombinedScore = null;
    this.generatedAt = null;
    this.nodeByGene = new Map();
    this.edgesByGene = new Map();
    this.pathwayById = new Map();
    this.geneToPathways = new Map();

    if (snapshot) {
      this._indexSnapshot(snapshot);
    }
  }

  ensureLoaded() {
    if (this.loaded) return true;
    if (!this.snapshotPath || !fs.existsSync(this.snapshotPath)) {
      return false;
    }
    const raw = JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
    this._indexSnapshot(raw);
    return true;
  }

  _indexSnapshot(snapshot) {
    this.datasetVersion = snapshot.datasetVersion ?? 'unknown';
    this.minCombinedScore = snapshot.minCombinedScore ?? 700;
    this.generatedAt = snapshot.generatedAt ?? null;

    this.nodeByGene.clear();
    this.edgesByGene.clear();
    this.pathwayById.clear();
    this.geneToPathways.clear();

    for (const node of snapshot.nodes ?? []) {
      const gene = node.geneSymbol?.toUpperCase();
      if (gene) {
        this.nodeByGene.set(gene, node);
      }
    }

    for (const edge of snapshot.edges ?? []) {
      const src = edge.sourceGene?.toUpperCase();
      const tgt = edge.targetGene?.toUpperCase();
      if (!src || !tgt) continue;

      if (!this.edgesByGene.has(src)) this.edgesByGene.set(src, []);
      if (!this.edgesByGene.has(tgt)) this.edgesByGene.set(tgt, []);
      this.edgesByGene.get(src).push(edge);
      this.edgesByGene.get(tgt).push(edge);
    }

    for (const pathway of snapshot.pathways ?? []) {
      if (pathway?.pathwayId) {
        this.pathwayById.set(pathway.pathwayId, pathway);
      }
    }

    for (const [gene, pathwayIds] of Object.entries(snapshot.geneToPathways ?? {})) {
      this.geneToPathways.set(gene.toUpperCase(), pathwayIds);
    }

    this.loaded = true;
  }

  getManifest() {
    const isLoaded = this.ensureLoaded();
    return {
      loaded: isLoaded,
      datasetVersion: this.datasetVersion,
      minCombinedScore: this.minCombinedScore,
      generatedAt: this.generatedAt,
      counts: {
        nodes: this.nodeByGene.size,
        pathways: this.pathwayById.size,
        mappedGenes: this.geneToPathways.size,
      },
    };
  }

  getGeneNeighbors(geneSymbol, minScore = 700) {
    if (!this.ensureLoaded()) return [];
    const key = String(geneSymbol).trim().toUpperCase();
    const edges = this.edgesByGene.get(key) ?? [];
    return edges
      .filter((e) => e.combinedScore >= minScore)
      .map((e) => ({
        geneSymbol: e.sourceGene.toUpperCase() === key ? e.targetGene : e.sourceGene,
        combinedScore: e.combinedScore,
        normalizedWeight: e.normalizedWeight,
      }))
      .sort((a, b) => b.combinedScore - a.combinedScore);
  }

  getGenePathways(geneSymbol) {
    if (!this.ensureLoaded()) return [];
    const key = String(geneSymbol).trim().toUpperCase();
    const ids = this.geneToPathways.get(key) ?? [];
    return ids.map((id) => this.pathwayById.get(id)).filter(Boolean);
  }

  getPathway(pathwayId) {
    if (!this.ensureLoaded()) return null;
    return this.pathwayById.get(String(pathwayId).trim()) ?? null;
  }

  extractSubnetwork(genes, { minScore = 700, expandNeighbors = true } = {}) {
    if (!this.ensureLoaded()) return null;

    const seedGenes = new Set(genes.map((g) => String(g).trim().toUpperCase()).filter(Boolean));
    const activeGenes = new Set(seedGenes);
    const edgeMap = new Map();

    for (const seed of seedGenes) {
      const incident = this.edgesByGene.get(seed) ?? [];
      for (const edge of incident) {
        if (edge.combinedScore < minScore) continue;
        const src = edge.sourceGene.toUpperCase();
        const tgt = edge.targetGene.toUpperCase();

        if (expandNeighbors || (seedGenes.has(src) && seedGenes.has(tgt))) {
          activeGenes.add(src);
          activeGenes.add(tgt);
          const pairKey = src < tgt ? `${src}\0${tgt}` : `${tgt}\0${src}`;
          edgeMap.set(pairKey, edge);
        }
      }
    }

    if (expandNeighbors) {
      for (const gene of activeGenes) {
        for (const edge of this.edgesByGene.get(gene) ?? []) {
          if (edge.combinedScore < minScore) continue;
          const src = edge.sourceGene.toUpperCase();
          const tgt = edge.targetGene.toUpperCase();
          if (activeGenes.has(src) && activeGenes.has(tgt)) {
            const pairKey = src < tgt ? `${src}\0${tgt}` : `${tgt}\0${src}`;
            edgeMap.set(pairKey, edge);
          }
        }
      }
    }

    const nodes = Array.from(activeGenes)
      .sort()
      .map(
        (g) =>
          this.nodeByGene.get(g) ?? {
            geneSymbol: g,
            stringId: null,
            uniprotId: null,
            ensemblGeneId: null,
          }
      );

    const geneToPathways = {};
    const pathwaySet = new Map();

    for (const gene of activeGenes) {
      const pIds = this.geneToPathways.get(gene) ?? [];
      if (pIds.length > 0) {
        geneToPathways[gene] = pIds;
        for (const pid of pIds) {
          const p = this.pathwayById.get(pid);
          if (p) pathwaySet.set(pid, p);
        }
      }
    }

    return {
      contractVersion: '1.0.0',
      datasetVersion: this.datasetVersion,
      speciesTaxonId: 9606,
      minCombinedScore: minScore,
      generatedAt: new Date().toISOString(),
      nodes,
      edges: Array.from(edgeMap.values()),
      geneToPathways,
      pathways: Array.from(pathwaySet.values()),
    };
  }
}
