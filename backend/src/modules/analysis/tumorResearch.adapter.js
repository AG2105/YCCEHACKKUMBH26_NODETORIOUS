import { z } from 'zod';
import { MlClient } from '../../clients/ml.js';

export function registerTumorResearch(registry, {
  client = new MlClient(process.env.SIGNATURE_ML_SERVICE_URL ?? 'http://localhost:8001', {
    expectedService: 'signature-pathway-ml', expectedVersion: '1.0.0',
  }),
} = {}) {
  return registry.register('tumorResearch', {
    moduleVersion: 'tumor-research-2',
    description: 'SBS96, ID83, Reactome ORA and conditional research subtype',
    outputContract: 'TumorResearchResult',
    parameters: z.object({ network: z.boolean().default(false) }).strict(),
    timeoutMs: 125000, maxAttempts: 1, idempotent: true,
    readiness: ({profile}) => ({ready: profile.sampleMetadata.length === 1, reason: 'UNSUPPORTED_CONFIGURATION'}),
    handler: async c => client.executeBoundary('/api/v2/tumor-research/analyze', 'TumorResearchResult', {
      request: {schemaVersion:'1.0.0', analysisId:c.analysisId, profile:c.profile},
      network: c.configuration.network === true,
    }, c.analysisId, c),
  });
}
