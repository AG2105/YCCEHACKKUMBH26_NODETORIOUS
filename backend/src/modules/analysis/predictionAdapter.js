import { MlClient } from '../../clients/ml.js';
import { envelope } from './scientificAdapters.js';

export function registerPredictionAdapter(
  registry,
  {
    ml = new MlClient(process.env.SIGNATURE_ML_SERVICE_URL ?? 'http://localhost:8001'),
  } = {}
) {
  registry.register('prediction', {
    moduleVersion: 'metabric-panel-0.1.0',
    description: 'METABRIC 168-gene logistic classifier for Basal subtype research scoring',
    hardDependencies: [],
    optionalDependencies: [],
    idempotent: true,
    maxAttempts: 1,
    timeoutMs: 125000,
    readiness: async ({ profile }) => {
      try {
        await ml.health();
        return {
          ready: profile.mutations.length > 0,
          reason: 'MISSING_INPUT_FIELDS',
        };
      } catch {
        return { ready: false, reason: 'SERVICE_UNAVAILABLE' };
      }
    },
    handler: async (c) => {
      await c.reportProgress?.({ percentage: 25, stage: 'executing' });
      const data = await ml.execute(
        '/api/v1/models/metabric-0.1.0/predict',
        'ProfileAnalysisRequest',
        'PredictionResult',
        { schemaVersion: '1.0.0', analysisId: c.analysisId, profile: c.profile },
        c
      );
      return envelope(c, 'metabric-panel-0.1.0', data);
    },
  });

  return registry;
}
