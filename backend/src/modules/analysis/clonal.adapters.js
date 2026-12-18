import { z } from 'zod';
import { createClonalClient } from '../../clients/clonal.client.js';
import { ExecutionFailure } from './state.js';

const positive = z.number().finite().positive();
const parameters = {
  clonalEvolution: z.object({
    mutationMultiplicity: positive.optional(),
    mutationMultiplicities: z.record(z.string(), positive).optional(),
    reconstructPhylogeny: z.boolean().default(true),
  }).strict(),
  resistanceForecast: z.object({ drugIds: z.array(z.string().min(1)).max(100).default([]) }).strict(),
  simulation: z.object({
    scenarioConfiguration: z.record(z.string(), z.unknown()),
    hypotheticalTherapySchedule: z.array(z.record(z.string(), z.unknown())).max(1000),
    timePoints: z.array(z.number().finite().nonnegative()).min(2).max(10001),
    timeUnit: z.literal('days'),
    exclusivePopulationFractions: z.record(z.string(), z.number().min(0).max(1)).optional(),
  }).strict(),
};

function mutationReady(profile, configuration) {
  if (profile.sampleMetadata.length !== 1 || !profile.mutations.length) return false;
  const sample = profile.sampleMetadata[0];
  if (!(sample.tumourPurity > 0)) return false;
  const supplied = configuration.mutationMultiplicities
    ?? sample.metadata.clonality?.mutationMultiplicities ?? {};
  return profile.mutations.every(mutation => {
    const multiplicity = supplied[mutation.mutationId] ?? configuration.mutationMultiplicity;
    const cn = mutation.totalCopyNumber ?? profile.copyNumberSegments.find(segment =>
      segment.sampleId === mutation.sampleId && segment.chromosome === mutation.chromosome
      && segment.genomeBuild === mutation.genomeBuild
      && segment.startPosition <= mutation.position && segment.endPosition >= mutation.endPosition
    )?.totalCopyNumber;
    return mutation.vaf !== null && cn !== null && cn !== undefined
      && typeof multiplicity === 'number' && multiplicity > 0;
  });
}

async function checkedReadiness(client, ready) {
  if (!ready || !client.health) return {ready, reason:'MISSING_INPUT_FIELDS'};
  try { await client.health(); return {ready:true}; }
  catch { return {ready:false,reason:'SERVICE_UNAVAILABLE'}; }
}

function dependency(context, name) {
  const artifact = context.dependencyArtifacts[name];
  if (!artifact || artifact.status !== 'COMPLETED') throw new ExecutionFailure('SERVICE_UNAVAILABLE');
  // Reused artifacts retain their scientific source identity. A new run must not relabel them.
  if (artifact.data?.analysisId && artifact.analysisId !== context.analysisId) {
    throw new ExecutionFailure('VALIDATION_ERROR', false);
  }
  return artifact.data;
}

function envelope(context, data, started) {
  return {
    schemaVersion: '1.0.0', analysisId: context.analysisId, module: context.moduleId,
    moduleVersion: 'param-http-1', status: 'COMPLETED', data,
    warnings: data.warnings ?? [], errors: [],
    startedAt: new Date(started).toISOString(), completedAt: new Date().toISOString(),
    durationMs: Date.now()-started,
    provenance: {
      schemaVersion: '1.0.0', sources: Object.values(context.dependencyArtifacts)
        .flatMap(value => value.provenance?.sources ?? []),
      softwareVersion: 'param-http-1',
      notes: [
        'Canonical Python service output; biological assumptions and source IDs retained in data',
        ...context.profile.sourceFiles.map(file => 'Input ' + file.fileId + ' SHA-256 ' + file.sha256),
        ...Object.entries(context.dependencyArtifacts).map(([name, value]) =>
          'Dependency ' + name + ' retains source analysis ' + value.analysisId),
      ],
    },
  };
}

export function registerClonalAdapters(registry, { client = createClonalClient() } = {}) {
  const register = (id, hardDependencies, optionalDependencies, readiness, operation) => {
    registry.register(id, {
      moduleVersion: 'param-http-1', parameters: parameters[id],
      requiresCurrentDependencyIdentity: true,
      hardDependencies, optionalDependencies, idempotent: true,
      maxAttempts: 2, timeoutMs: Number(process.env.ML_REQUEST_TIMEOUT_MS ?? 120000) + 1000,
      readiness, handler: async context => {
        context.signal?.throwIfAborted();
        const started = Date.now();
        const data = await operation(context);
        context.signal?.throwIfAborted();
        return envelope(context, data, started);
      },
    });
  };
  register('clonalEvolution', [], [], ({profile, configuration}) => checkedReadiness(client, mutationReady(profile, configuration)), async context => {
    const config = parameters.clonalEvolution.parse(context.configuration);
    const profile = structuredClone(context.profile);
    const sample = profile.sampleMetadata[0];
    const original = sample.metadata.clonality?.mutationMultiplicities ?? {};
    sample.metadata.clonality = {
      ...sample.metadata.clonality,
      mutationMultiplicities: Object.fromEntries(profile.mutations.map(mutation => [
        mutation.mutationId,
        config.mutationMultiplicities?.[mutation.mutationId]
          ?? config.mutationMultiplicity ?? original[mutation.mutationId],
      ])),
    };
    const request = { schemaVersion:'1.0.0', analysisId:context.analysisId, profile };
    const options = { signal:context.signal };
    let result = await client.call('clonality', request, options);
    if (config.reconstructPhylogeny) {
      result = await client.call('phylogeny', {...request, clonalResult:result}, options);
    }
    if (config.mutationMultiplicity !== undefined) {
      result.assumptions.push('Mutation multiplicity explicitly supplied as a common caller assumption');
    }
    return result;
  });
  register('resistanceForecast', ['clonalEvolution'], ['clinicalEvidence'],
    ({configuration}) => ({ready:Array.isArray(configuration.drugIds)
      && configuration.drugIds.length > 0, reason:'MISSING_INPUT_FIELDS'}),
    context => client.call('resistance', {
      schemaVersion:'1.0.0', analysisId:context.analysisId, profile:context.profile,
      clonalResult:dependency(context,'clonalEvolution'),
      drugIds:context.configuration.drugIds,
      clinicalEvidence:context.dependencyArtifacts.clinicalEvidence
        ? dependency(context,'clinicalEvidence') : [],
    }, {signal:context.signal}));
  register('simulation', ['clonalEvolution','resistanceForecast'], ['clinicalEvidence'],
    ({configuration}) => ({ready:Boolean(configuration.scenarioConfiguration
      && configuration.timePoints?.length >= 2), reason:'MISSING_INPUT_FIELDS'}),
    context => {
      const config = parameters.simulation.parse(context.configuration);
      const clonalResult = structuredClone(dependency(context,'clonalEvolution'));
      if (config.exclusivePopulationFractions) {
        const fractions = config.exclusivePopulationFractions;
        if (Object.keys(fractions).length !== clonalResult.clones.length
            || clonalResult.clones.some(clone => !Object.hasOwn(fractions, clone.cloneId))) {
          throw new ExecutionFailure('VALIDATION_ERROR', false);
        }
        for (const clone of clonalResult.clones) clone.exclusivePopulationFraction=fractions[clone.cloneId];
        delete config.exclusivePopulationFractions;
      }
      const resistanceResult = dependency(context,'resistanceForecast');
      if (config.scenarioConfiguration.parameterProvenance === 'assay-derived') {
        config.scenarioConfiguration = structuredClone(config.scenarioConfiguration);
        config.scenarioConfiguration.assayCalibration = {
          ...config.scenarioConfiguration.assayCalibration,
          resistanceRequest: {
            schemaVersion:'1.0.0', analysisId:context.analysisId,
            profile:context.profile, clonalResult,
            drugIds:[...new Set(resistanceResult.relationships.map(row=>row.drugId))],
            clinicalEvidence:context.dependencyArtifacts.clinicalEvidence
              ? dependency(context,'clinicalEvidence') : [],
          },
        };
      }
      return client.call('simulation', {
        schemaVersion:'1.0.0', analysisId:context.analysisId,
        clonalResult, resistanceResult, ...config, researchOnly:true,
      }, {signal:context.signal});
    });
  return registry;
}
