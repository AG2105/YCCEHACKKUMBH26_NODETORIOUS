import { registerClonalAdapters } from './clonal.adapters.js';
import { registerGraphAdapter } from './graphAdapter.js';
import { registerPathwayAdapter } from './pathwayAdapter.js';
import { registerPredictionAdapter } from './predictionAdapter.js';
import { registerScientificAdapters } from './scientificAdapters.js';
import { ModuleRegistry } from './registry.js';
import { createClinicalPipeline } from '../evidence/evidence.pipeline.js';
import { ExecutionFailure } from './state.js';
import { clinicalReportStore } from '../evidence/evidence.reports.js';
import { ReferenceStore } from '../reference-data/store.js';
import { registerCohortAdapter } from '../cohorts/cohortAdapter.js';

export function createProductionRegistry(models, {
  pipeline = createClinicalPipeline(models),
  cohortStore = new ReferenceStore(),
  clonalClient,
} = {}) {
  const registry = new ModuleRegistry();
  const reports = clinicalReportStore(models.Case.db);
  registry.register('clinicalEvidence', {
    moduleVersion: 'clinical-pipeline-2',
    description: 'Stored canonical profile â†’ Ensembl annotation for missing fields â†’ CIViC evidence',
    // Annotation is performed inside this adapter because Vedansh's rich result differs
    // from the frozen AnnotationResult envelope. Other modules remain explicitly unregistered.
    hardDependencies: [], optionalDependencies: [],
    idempotent: true, maxAttempts: 1, timeoutMs: 300000,
    readiness: ({ profile }) => ({ ready: profile.mutations.length > 0, reason: 'MISSING_INPUT_FIELDS' }),
    handler: async context => {
      const started = Date.now();
      const result = await pipeline.evaluate(context.profile, { signal: context.signal });
      context.signal?.throwIfAborted();
      await reports.save(context.analysisId, result, context.signal);
      // The worker cannot publish partially unavailable data as a complete artifact.
      if (result.status !== 'complete') {
        const providerFailure = result.results.some(r => ['provider_unavailable', 'snapshot_miss'].includes(r.status));
        throw new ExecutionFailure(providerFailure ? 'SERVICE_UNAVAILABLE' : 'MISSING_INPUT_FIELDS', providerFailure);
      }
      const warnings = result.results.flatMap(r => r.warnings).map(message => ({ code: 'EVIDENCE_CONTEXT', message }));
      return {
        schemaVersion: '1.0.0', analysisId: context.analysisId, module: 'clinicalEvidence',
        moduleVersion: 'clinical-pipeline-2', status: 'COMPLETED', data: result.clinicalEvidence,
        warnings: [...new Map(warnings.map(w => [w.message, w])).values()], errors: [],
        startedAt: new Date(started).toISOString(), completedAt: new Date().toISOString(), durationMs: Date.now() - started,
        provenance: result.graph.metadata.provenance,
      };
    },
  });
  registerCohortAdapter(registry, { store: cohortStore });
  registerScientificAdapters(registry, { includeParam: false });
  registerClonalAdapters(registry, clonalClient ? { client: clonalClient } : {});
  registerPredictionAdapter(registry);
  return registerGraphAdapter(registerPathwayAdapter(registry));
}
