export { EnsemblVepClient, formatVepRegionVariant, getEnsemblBaseUrl } from '../../integrations/ensembl/vepClient.js';
export { annotateMutationProfile } from './annotations.service.js';
export { createAnnotationsRouter } from './annotations.routes.js';
export {
  selectPrimaryTranscript,
  formatShortProteinChange,
  mapVepRecordToAnnotatedMutation,
  buildFallbackAnnotation,
} from './vepMapper.js';
