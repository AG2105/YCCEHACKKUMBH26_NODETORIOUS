import { z } from 'zod';
import { createClonalClient } from '../../clients/clonal.client.js';
import { ExecutionFailure } from './state.js';

const positive = z.number().finite().positive();
const parameters = {
  clonalEvolution: z.object({
    mutationMultiplicity: positive.optional(),
    mutationMultiplicities: z.record(z.string(), positive).optional(),
    tumourPurity: positive.max(1).optional(),
    mutationInputs: z.record(z.string(), z.object({
      vaf: z.number().finite().min(0).max(1).optional(),
      totalCopyNumber: positive.optional(),
    }).strict()).optional(),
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

export function configuredClonalProfile(source, configuration = {}) {
  const config = parameters.clonalEvolution.parse(configuration);
  const profile = structuredClone(source);
  if (profile.sampleMetadata.length !== 1) return profile;
  if (config.tumourPurity !== undefined) profile.sampleMetadata[0].tumourPurity = config.tumourPurity;
  const ids = new Set(profile.mutations.map(m => m.mutationId));
  if (Object.keys(config.mutationInputs ?? {}).some(id => !ids.has(id)) || Object.keys(config.mutationMultiplicities ?? {}).some(id => !ids.has(id))) throw new ExecutionFailure('VALIDATION_ERROR', false);
  for (const mutation of profile.mutations) Object.assign(mutation, config.mutationInputs?.[mutation.mutationId] ?? {});
  return profile;
}

function mutationReady(source, configuration = {}) {
  const profile = configuredClonalProfile(source, configuration);
  if (profile.sampleMetadata.length !== 1 || !profile.mutations.length) return false;
  const sample = profile.sampleMetadata[0];
  if (!(sample.tumourPurity > 0 && sample.tumourPurity <= 1)) return false;
  const stored = sample.metadata.clonality?.mutationMultiplicities ?? {};
  return profile.mutations.every(mutation => {
    const multiplicity = configuration.mutationMultiplicities?.[mutation.mutationId]
      ?? configuration.mutationMultiplicity ?? stored[mutation.mutationId];
    const segments = profile.copyNumberSegments.filter(segment =>
      segment.sampleId === mutation.sampleId && segment.chromosome === mutation.chromosome
      && segment.genomeBuild === mutation.genomeBuild
      && segment.startPosition <= mutation.position && segment.endPosition >= mutation.endPosition
    );
    const cn = mutation.totalCopyNumber ?? (segments.length === 1 ? segments[0].totalCopyNumber : null);
    const ccf = mutation.vaf * (sample.tumourPurity * cn + (1 - sample.tumourPurity) * 2) / (sample.tumourPurity * multiplicity);
    return /^(?:[1-9]|1[0-9]|2[0-2])$/.test(mutation.chromosome)
      && (!mutation.filters.length || mutation.filters.join(',') === 'PASS')
      && Number.isFinite(mutation.vaf) && mutation.vaf >= 0 && mutation.vaf <= 1 && cn > 0
      && Number.isFinite(multiplicity) && multiplicity > 0 && multiplicity <= cn && ccf >= 0 && ccf <= 1;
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
      description: {clonalEvolution:'Copy-number adjusted CCF clustering and conditional phylogeny', resistanceForecast:'Matched clone–drug assays, or explicit UNKNOWN results when quantitative data is absent', simulation:'Hypothetical tumour population dynamics with caller-specified rates'}[id],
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
  register('clonalEvolution', [], [], async ({profile, configuration}) => ({...await checkedReadiness(client, mutationReady(profile, configuration)), missingPrerequisites: ['consistent VAF, purity, copy number and multiplicity (CCF in [0,1])']}), async context => {
    const config = parameters.clonalEvolution.parse(context.configuration);
    const profile = configuredClonalProfile(context.profile, config);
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
    if (config.tumourPurity !== undefined || Object.keys(config.mutationInputs ?? {}).length) {
      result.assumptions.push('Run-specific measured purity/VAF/copy-number inputs explicitly supplied by the caller; original stored profile retained');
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
