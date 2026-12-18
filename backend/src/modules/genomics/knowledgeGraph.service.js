/**
 * Build a Cytoscape.js-compatible biological knowledge graph:
 *   Mutation -> Gene -> Protein <-> Protein
 *   Gene -> Pathway
 *   Protein -> Structure
 */
export function buildBiologicalKnowledgeGraph({
  sampleId,
  annotatedMutations = [],
  pathwayNetwork = null,
  proteins = [],
}) {
  if (!sampleId) {
    const err = new Error('sampleId is required');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const nodeMap = new Map();
  const edgeMap = new Map();
  let edgeCounter = 0;

  const addNode = (id, label, type, extra = {}) => {
    if (!id || nodeMap.has(id)) return;
    nodeMap.set(id, { data: { id, label, type, ...extra } });
  };

  const addEdge = (source, target, relationship, { weight = null, sourceDb = null } = {}) => {
    if (!source || !target) return;
    const key = `${source}->${target}:${relationship}`;
    if (edgeMap.has(key)) return;
    edgeCounter += 1;
    edgeMap.set(key, {
      data: {
        id: `bio_e_${edgeCounter}`,
        source,
        target,
        relationship,
        weight,
        sourceDb,
      },
    });
  };

  // 1. Mutation -> Gene
  for (const mut of annotatedMutations) {
    const mutId = `mut:${mut.mutationId}`;
    const mutLabel = mut.gene
      ? `${mut.gene}${mut.proteinChange ? ` ${mut.proteinChange}` : ''}`
      : mut.mutationId;

    addNode(mutId, mutLabel, 'Mutation', {
      mutationId: mut.mutationId,
      consequence: mut.consequence ?? null,
      impact: mut.impact ?? null,
      vaf: mut.vaf ?? null,
    });

    if (mut.gene) {
      const geneSymbol = mut.gene.toUpperCase();
      const geneId = `gene:${geneSymbol}`;
      addNode(geneId, geneSymbol, 'Gene', { geneId: mut.geneId ?? null });
      addEdge(mutId, geneId, 'AFFECTS_GENE', {
        weight: 1.0,
        sourceDb: mut.annotationSource === 'ensembl_vep' ? 'Ensembl_VEP' : 'Input',
      });
    }
  }

  // 2. Gene -> Protein & Protein -> Structure
  const geneToProteinId = new Map();
  for (const prot of proteins) {
    if (!prot?.geneSymbol) continue;
    const geneSymbol = prot.geneSymbol.toUpperCase();
    const geneId = `gene:${geneSymbol}`;
    addNode(geneId, geneSymbol, 'Gene');

    if (prot.uniprotAccession) {
      const protId = `prot:${prot.uniprotAccession}`;
      geneToProteinId.set(geneSymbol, protId);
      addNode(protId, `${prot.uniprotAccession} (${geneSymbol})`, 'Protein', {
        uniprotAccession: prot.uniprotAccession,
        proteinName: prot.proteinName ?? null,
      });
      addEdge(geneId, protId, 'ENCODES_PROTEIN', { weight: 1.0, sourceDb: 'UniProt' });

      for (const struct of prot.structures ?? []) {
        const structId = `struct:${struct.structureId}`;
        addNode(structId, `${struct.source === 'alphafold' ? 'AlphaFold' : 'PDB'} ${struct.structureId}`, 'Structure', {
          structureUrl: struct.structureUrl,
          format: struct.format,
          resolutionAngstrom: struct.resolutionAngstrom ?? null,
          meanPlddt: struct.meanPlddt ?? null,
        });
        addEdge(protId, structId, 'HAS_STRUCTURE', {
          weight: 1.0,
          sourceDb: struct.source === 'alphafold' ? 'AlphaFoldDB' : 'RCSB_PDB',
        });
      }
    }
  }

  // 3. STRING Protein <-> Protein & Reactome Gene -> Pathway
  if (pathwayNetwork) {
    for (const edge of pathwayNetwork.edges ?? []) {
      const srcGene = edge.sourceGene?.toUpperCase();
      const tgtGene = edge.targetGene?.toUpperCase();
      if (!srcGene || !tgtGene) continue;

      const srcNode = geneToProteinId.get(srcGene) ?? `gene:${srcGene}`;
      const tgtNode = geneToProteinId.get(tgtGene) ?? `gene:${tgtGene}`;

      if (!nodeMap.has(srcNode)) addNode(srcNode, srcGene, geneToProteinId.has(srcGene) ? 'Protein' : 'Gene');
      if (!nodeMap.has(tgtNode)) addNode(tgtNode, tgtGene, geneToProteinId.has(tgtGene) ? 'Protein' : 'Gene');

      addEdge(srcNode, tgtNode, 'INTERACTS_WITH', {
        weight: edge.normalizedWeight ?? (edge.combinedScore != null ? edge.combinedScore / 1000 : null),
        sourceDb: 'STRING',
      });
    }

    const pathwayById = new Map((pathwayNetwork.pathways ?? []).map((p) => [p.pathwayId, p]));
    for (const [gene, pathwayIds] of Object.entries(pathwayNetwork.geneToPathways ?? {})) {
      const geneSymbol = gene.toUpperCase();
      const geneNodeId = `gene:${geneSymbol}`;
      addNode(geneNodeId, geneSymbol, 'Gene');

      for (const pid of pathwayIds) {
        const meta = pathwayById.get(pid);
        const pathwayNodeId = `pathway:${pid}`;
        addNode(pathwayNodeId, meta?.name ?? pid, 'Pathway', {
          pathwayId: pid,
          topLevelPathwayName: meta?.topLevelPathwayName ?? null,
        });
        addEdge(geneNodeId, pathwayNodeId, 'PARTICIPATES_IN', {
          weight: 1.0,
          sourceDb: 'Reactome',
        });
      }
    }
  }

  const nodes = Array.from(nodeMap.values());
  const edges = Array.from(edgeMap.values());
  const nodeTypes = {};
  for (const n of nodes) {
    const t = n.data.type;
    nodeTypes[t] = (nodeTypes[t] ?? 0) + 1;
  }

  return {
    contractVersion: '1.0.0',
    sampleId,
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    stats: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodeTypes,
    },
  };
}
