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

    const availability={uniprot:'available',rcsb:'available',alphafold:'available'};
    const failure=(provider,fallback)=>error=>{availability[provider]=error.status?`unavailable:HTTP_${error.status}`:'unavailable';return fallback;};
    const uniprot = await this.uniprotClient.fetchByGeneSymbol(cleanGene).catch(failure('uniprot',null));
    if (!uniprot) {
      if(availability.uniprot==='available')availability.uniprot='no_mapping';
      availability.rcsb='not_requested';availability.alphafold='not_requested';
      return {
        availability,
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

    const [pdbResult, alphafoldStructure] = await Promise.all([
      (this.pdbClient.fetchTopEntriesWithStatus?this.pdbClient.fetchTopEntriesWithStatus(uniprot.pdbIds??[],this.maxPdbStructures):this.pdbClient.fetchTopEntries(uniprot.pdbIds??[],this.maxPdbStructures).then(structures=>({structures,availability:'available'}))).catch(failure('rcsb',{structures:[],availability:'unavailable'})),
      uniprot.uniprotAccession
        ? this.alphafoldClient.fetchPrediction(uniprot.uniprotAccession).catch(failure('alphafold',null))
        : Promise.resolve(null),
    ]);

    if(!alphafoldStructure&&availability.alphafold==='available')availability.alphafold='no_prediction';
    availability.rcsb=pdbResult.availability;
    const structures = [...pdbResult.structures];
    if (alphafoldStructure) {
      structures.push(alphafoldStructure);
    }

    return {
      availability,structureInterpretation:'Reference or predicted wild-type structures; no mutation-specific conformation calculation',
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

    if(byGene.size>25)throw Object.assign(new Error('Protein gene limit exceeded'),{status:413});
    const entries = [...byGene], results = [];
    // Bound provider traffic while avoiding a serial waterfall for multi-gene profiles.
    for (let offset = 0; offset < entries.length; offset += 3) {
      results.push(...await Promise.all(entries.slice(offset, offset + 3)
        .map(([gene, rows]) => this.getProteinIntelligence(gene, rows))));
    }

    return {
      contractVersion: '1.0.0',
      geneCount: results.length,
      proteins: results,
    };
  }
}
