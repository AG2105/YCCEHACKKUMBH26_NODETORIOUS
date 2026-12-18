import { z } from 'zod';
import { createClonalClient } from '../../clients/clonal.client.js';
import { ExecutionFailure } from './state.js';

const positive = z.number().finite().positive();
const nonnegative = z.number().finite().nonnegative();
const copyNumberState = z.object({
  fraction: z.number().finite().min(0).max(1),
  totalCopyNumber: z.number().finite().min(0).max(20),
  mutationMultiplicity: positive.max(20).optional(),
}).strict();
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function resistanceDrugIds(profile, configuration) {
  if (configuration.drugIds?.length) return configuration.drugIds;
  if (profile.sampleMetadata.length !== 1) return [];
  const assays = profile.sampleMetadata[0].metadata.quantitativeResponseAssays;
  if (!Array.isArray(assays)) return [];
  return [...new Set(assays.map(assay => assay?.drugId).filter(id => typeof id === 'string' && id.trim()))].slice(0, 100);
}
const parameters = {
  clonalEvolution: z.object({
    mutationMultiplicity: positive.optional(),
    mutationMultiplicities: z.record(z.string(), positive).optional(),
    tumourPurity: positive.max(1).optional(),
    mutationInputs: z.record(z.string(), z.object({
      vaf: z.number().finite().min(0).max(1).optional(),
      totalCopyNumber: positive.optional(),
    }).strict()).optional(),
    inferMultiplicity: z.boolean().default(false),
    focusSampleId: z.string().min(1).optional(),
    normalCopyNumbersBySample: z.record(z.string(), z.object({
      X: nonnegative.max(4).optional(),
      Y: nonnegative.max(4).optional(),
    }).strict()).optional(),
    normalCopyNumbersByMutation: z.record(
      z.string(), z.record(z.string(), nonnegative.max(4)),
    ).optional(),
    copyNumberStates: z.record(z.string(), z.array(copyNumberState).min(1).max(16)).optional(),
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
  const ids = new Map(profile.mutations.map(mutation => [mutation.mutationId, mutation.sampleId]));
  if ([config.mutationInputs, config.mutationMultiplicities, config.copyNumberStates]
    .some(values => Object.keys(values ?? {}).some(id => !ids.has(id)))
    || Object.entries(config.normalCopyNumbersByMutation ?? {}).some(([sampleId, values]) =>
      Object.keys(values).some(id => ids.get(id) !== sampleId))) {
    throw new ExecutionFailure('VALIDATION_ERROR', false);
  }
  if (profile.sampleMetadata.length !== 1) return profile;
  if (config.tumourPurity !== undefined) profile.sampleMetadata[0].tumourPurity = config.tumourPurity;
  for (const mutation of profile.mutations) Object.assign(mutation, config.mutationInputs?.[mutation.mutationId] ?? {});
  return profile;
}

function measuredCounts(mutation) {
  return Number.isInteger(mutation.totalReadDepth) && mutation.totalReadDepth > 0
    && Number.isInteger(mutation.alternateReadCount)
    && mutation.alternateReadCount >= 0 && mutation.alternateReadCount <= mutation.totalReadDepth;
}

function mutationReady(source, configuration = {}) {
  const profile = configuredClonalProfile(source, configuration);
  if (!profile.sampleMetadata.length || !profile.mutations.length) return false;
  if (profile.sampleMetadata.length > 16) return false;
  if (profile.sampleMetadata.some(s=>!Number.isFinite(s.tumourPurity)
    || s.tumourPurity<=0 || s.tumourPurity>1)) return false;
  if (profile.sampleMetadata.length > 1) {
    const sampleIds=new Set(profile.sampleMetadata.map(sample=>sample.sampleId));
    const firstSample=[...profile.sampleMetadata].sort((a,b)=>a.sampleId.localeCompare(b.sampleId))[0];
    const focusSampleId=configuration.focusSampleId??firstSample.metadata?.clonality?.focusSampleId;
    if (!sampleIds.has(focusSampleId)) return false;
    const loci=new Map();
    for (const mutation of profile.mutations) {
      const key=[mutation.chromosome,mutation.position,mutation.endPosition,
        mutation.referenceAllele,mutation.alternateAllele].join(':');
      const observed=loci.get(key)??new Set();
      if (measuredCounts(mutation)) observed.add(mutation.sampleId);
      loci.set(key,observed);
    }
    if (profile.mutations.length > 10000 || loci.size > 5000
      || ![...sampleIds].some(id => [...loci.values()].every(observed => observed.has(id)))) return false;
    const builds=new Set(profile.mutations.map(mutation=>mutation.genomeBuild));
    if (builds.size!==1 || profile.sampleMetadata.some(sample=>sample.genomeBuild!==[...builds][0])) return false;
  }
  return profile.mutations.every(mutation => {
    const sample=profile.sampleMetadata.find(s=>s.sampleId===mutation.sampleId);
    if(!sample)return false;
    const metadataConfig=sample.metadata?.clonality;
    if(metadataConfig!==undefined && !isRecord(metadataConfig)) return false;
    const original=metadataConfig??{};
    if(['mutationMultiplicities','copyNumberStates','normalCopyNumbers','normalCopyNumbersByMutation']
      .some(key=>original[key]!==undefined && !isRecord(original[key]))) return false;
    const multiplicity = configuration.mutationMultiplicities?.[mutation.mutationId]
      ?? configuration.mutationMultiplicity ?? original.mutationMultiplicities?.[mutation.mutationId];
    const segments = profile.copyNumberSegments.filter(segment =>
      segment.sampleId === mutation.sampleId && segment.chromosome === mutation.chromosome
      && segment.genomeBuild === mutation.genomeBuild
      && segment.startPosition <= mutation.position && segment.endPosition >= mutation.endPosition
    );
    const states=configuration.copyNumberStates?.[mutation.mutationId]
      ??original.copyNumberStates?.[mutation.mutationId];
    if (!states && (segments.length > 1 || (segments.length === 1 && mutation.totalCopyNumber != null
      && Math.abs(mutation.totalCopyNumber - segments[0].totalCopyNumber) > 1e-6))) return false;
    const cn = mutation.totalCopyNumber ?? segments[0]?.totalCopyNumber;
    const advanced=profile.sampleMetadata.length>1 || configuration.inferMultiplicity
      || original.inferMultiplicity || states
      || ['X','Y'].includes(mutation.chromosome.replace(/^chr/i,''));
    if(advanced) {
      const sexChromosome=['X','Y'].includes(mutation.chromosome.replace(/^chr/i,''));
      const normalForSample=configuration.normalCopyNumbersBySample?.[sample.sampleId]
        ??original.normalCopyNumbers;
      const hasSexCopyNumber=!sexChromosome
        || configuration.normalCopyNumbersByMutation?.[sample.sampleId]?.[mutation.mutationId]!==undefined
        || original.normalCopyNumbersByMutation?.[mutation.mutationId]!==undefined
        || normalForSample?.[mutation.chromosome.replace(/^chr/i,'')]!==undefined;
      const missingCounts = mutation.totalReadDepth == null || mutation.totalReadDepth === 0
        || mutation.alternateReadCount == null;
      return (measuredCounts(mutation) || (profile.sampleMetadata.length > 1 && missingCounts))
        && (cn!==null && cn!==undefined || states!==undefined) && hasSexCopyNumber;
    }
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

function prepareClonalProfile(source, config) {
  const profile = configuredClonalProfile(source, config);
  for (const sample of profile.sampleMetadata) {
    const metadataConfig = sample.metadata?.clonality;
    if (metadataConfig !== undefined && !isRecord(metadataConfig)) {
      throw new ExecutionFailure('VALIDATION_ERROR', false);
    }
    const original = metadataConfig ?? {};
    for (const key of ['mutationMultiplicities', 'copyNumberStates',
      'normalCopyNumbers', 'normalCopyNumbersByMutation']) {
      if (original[key] !== undefined && !isRecord(original[key])) {
        throw new ExecutionFailure('VALIDATION_ERROR', false);
      }
    }
    const multiplicities = Object.fromEntries(profile.mutations
      .filter(mutation => mutation.sampleId === sample.sampleId)
      .map(mutation => [mutation.mutationId, config.mutationMultiplicities?.[mutation.mutationId]
        ?? config.mutationMultiplicity ?? original.mutationMultiplicities?.[mutation.mutationId]])
      .filter(([, value]) => value !== undefined));
    const configuredStates = config.copyNumberStates
      ? Object.fromEntries(Object.entries(config.copyNumberStates)
        .filter(([mutationId]) => profile.mutations.some(mutation =>
          mutation.sampleId === sample.sampleId && mutation.mutationId === mutationId)))
      : undefined;
    sample.metadata.clonality = {
      ...original,
      mutationMultiplicities: multiplicities,
      inferMultiplicity: config.inferMultiplicity || original.inferMultiplicity,
      focusSampleId: config.focusSampleId ?? original.focusSampleId,
      normalCopyNumbers: {
        ...original.normalCopyNumbers,
        ...config.normalCopyNumbersBySample?.[sample.sampleId],
      },
      normalCopyNumbersByMutation: {
        ...original.normalCopyNumbersByMutation,
        ...config.normalCopyNumbersByMutation?.[sample.sampleId],
      },
      copyNumberStates: {
        ...original.copyNumberStates,
        ...configuredStates,
      },
    };
  }
  return profile;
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
  register(
    'clonalEvolution',
    [],
    [],
    async ({profile, configuration}) => ({
      ...await checkedReadiness(client, mutationReady(profile, configuration)),
      missingPrerequisites: profile.sampleMetadata.length > 1
        ? ['at least one complete locus-by-sample count column, focus sample, consistent purity, copy number and multiplicity']
        : ['consistent VAF, purity, copy number and multiplicity (CCF in [0,1])'],
    }),
    async context => {
      const config = parameters.clonalEvolution.parse(context.configuration);
      const profile = prepareClonalProfile(context.profile, config);
    const request = { schemaVersion:'1.0.0', analysisId:context.analysisId, profile };
    const options = { signal:context.signal };
    let result = await client.call('clonality', request, options);
    if (config.reconstructPhylogeny && !result.phylogenyDiagnostics) {
      result = await client.call('phylogeny', {...request, clonalResult:result}, options);
    }
    if (config.mutationMultiplicity !== undefined) {
      result.assumptions.push('Mutation multiplicity explicitly supplied as a common caller assumption');
    }
    if (config.tumourPurity !== undefined || Object.keys(config.mutationInputs ?? {}).length) {
      result.assumptions.push('Run-specific measured purity/VAF/copy-number inputs explicitly supplied by the caller; original stored profile retained');
    }
    return result;
    },
  );
  registry.get('clonalEvolution').jointReport = ({ analysisId, configuration, profile }, options) => {
    const config = parameters.clonalEvolution.parse(configuration);
    const prepared = prepareClonalProfile(profile, config);
    const advanced = prepared.sampleMetadata.length > 1
      || prepared.sampleMetadata.some(sample => {
        const settings = sample.metadata.clonality;
        return settings.advanced || settings.inferMultiplicity || Object.keys(settings.copyNumberStates).length;
      })
      || prepared.mutations.some(row => ['X', 'Y'].includes(row.chromosome.replace(/^chr/i, '')));
    if (!advanced) return null;
    return client.call('jointReport', { schemaVersion:'1.0.0', analysisId, profile:prepared }, options);
  };
  register('resistanceForecast', ['clonalEvolution'], ['clinicalEvidence'],
    ({profile, configuration}) => ({ready:resistanceDrugIds(profile, configuration).length > 0, reason:'MISSING_INPUT_FIELDS'}),
    context => client.call('resistance', {
      schemaVersion:'1.0.0', analysisId:context.analysisId, profile:context.profile,
      clonalResult:dependency(context,'clonalEvolution'),
      drugIds:resistanceDrugIds(context.profile, context.configuration),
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
