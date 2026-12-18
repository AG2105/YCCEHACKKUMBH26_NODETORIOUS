export { UniProtClient } from '../../integrations/uniprot/uniprotClient.js';
export { PdbClient } from '../../integrations/pdb/pdbClient.js';
export { AlphaFoldClient } from '../../integrations/alphafold/alphafoldClient.js';
export { parseProteinChange, mapMutationToProtein } from './residueMapper.js';
export { ProteinsService } from './proteins.service.js';
export { createProteinsRouter } from './proteins.routes.js';
