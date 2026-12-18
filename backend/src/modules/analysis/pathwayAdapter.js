import { MlClient } from '../../clients/ml.js';
import { envelope } from './scientificAdapters.js';

export function registerPathwayAdapter(registry, {
  ml = new MlClient(process.env.SIGNATURE_ML_SERVICE_URL ?? 'http://localhost:8001'),
} = {}) {
  return registry.register('pathways', {
    moduleVersion: 'reactome-ora-v1',
    description: 'Pinned Reactome ORA. Use tumorResearch for the full p/q-value table.',
    hardDependencies: [],
    optionalDependencies: [],
    idempotent: true, maxAttempts: 1, timeoutMs: 125000,
    readiness: ({profile}) => ({ready: profile.sampleMetadata.length === 1, reason: 'UNSUPPORTED_CONFIGURATION'}),
    handler: async c => {
      const data = await ml.execute('/api/v2/pathways/ora', 'ProfileAnalysisRequest', 'PathwayResult', {
        schemaVersion:'1.0.0', analysisId:c.analysisId, profile:c.profile,
      }, c);
      return envelope(c, 'reactome-ora-v1', data, data.sourceReferences);
    },
  });
}
