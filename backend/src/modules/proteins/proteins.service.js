import { UniProtClient } from '../../integrations/uniprot/uniprotClient.js';
import { PdbClient } from '../../integrations/pdb/pdbClient.js';
import { AlphaFoldClient } from '../../integrations/alphafold/alphafoldClient.js';
import { mapMutationToProtein } from './residueMapper.js';

export class ProteinsService {
  constructor({
    uniprotClient = new UniProtClient(),
    pdbClient = new PdbClient(),
    alphafoldClient = new AlphaFoldClient(),
    maxPdbStructures = 3,
  } = {}) {
    this.uniprotClient = uniprotClient;
    this.pdbClient = pdbClient;
    this.alphafoldClient = alphafoldClient;
    this.maxPdbStructures = maxPdbStructures;
  }

  async getProteinIntelligence(geneSymbol, mutations = []) {
    const cleanGene = String(geneSymbol ?? '').trim().toUpperCase();
    if (!cleanGene) {
      const err = new Error('geneSymbol is required');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const uniprot = await this.uniprotClient.fetchByGeneSymbol(cleanGene).catch(() => null);
    if (!uniprot) {
      return {
        contractVersion: '1.0.0',
        geneSymbol: cleanGene,
        uniprotAccession: null,
        proteinName: null,
        sequenceLength: null,
        sequence: null,
        domains: [],
        mappedMutations: mutations.map((m) => mapMutationToProtein(m, null)),
        structures: [],
      };
    }

    const [pdbStructures, alphafoldStructure] = await Promise.all([
      this.pdbClient.fetchTopEntries(uniprot.pdbIds ?? [], this.maxPdbStructures).catch(() => []),
      uniprot.uniprotAccession
        ? this.alphafoldClient.fetchPrediction(uniprot.uniprotAccession).catch(() => null)
        : Promise.resolve(null),
    ]);

    const structures = [...pdbStructures];
    if (alphafoldStructure) {
      structures.push(alphafoldStructure);
    }

    return {
      contractVersion: '1.0.0',
      geneSymbol: cleanGene,
      uniprotAccession: uniprot.uniprotAccession,
      proteinName: uniprot.proteinName,
      sequenceLength: uniprot.sequenceLength,
      sequence: uniprot.sequence,
      domains: uniprot.domains,
      mappedMutations: mutations.map((m) => mapMutationToProtein(m, uniprot)),
      structures,
    };
  }

  async mapMutationsAcrossGenes(mutations = []) {
    const byGene = new Map();
    for (const mut of mutations) {
      const gene = mut.gene?.trim().toUpperCase();
      if (!gene) continue;
      if (!byGene.has(gene)) byGene.set(gene, []);
      byGene.get(gene).push(mut);
    }

    const results = await Promise.all(
      Array.from(byGene.entries()).map(([gene, muts]) => this.getProteinIntelligence(gene, muts))
    );

    return {
      contractVersion: '1.0.0',
      geneCount: results.length,
      proteins: results,
    };
  }
}
