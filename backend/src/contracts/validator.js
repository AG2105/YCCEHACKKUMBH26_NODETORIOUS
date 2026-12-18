import { readFileSync, readdirSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

export const contractDirectory = new URL('../../../contracts/v1/', import.meta.url);
const ajv = new Ajv({ allErrors: true, strict: true });
addFormats(ajv);
export const contractNames = readdirSync(contractDirectory)
  .filter(name => name.endsWith('.schema.json')).map(name => name.replace('.schema.json', ''));
for (const name of contractNames) {
  ajv.addSchema(JSON.parse(readFileSync(new URL(`${name}.schema.json`, contractDirectory), 'utf8')));
}
// Eager compilation catches broken references even for unused modules.
for (const name of contractNames) ajv.getSchema(`${name}.schema.json`);
// Opt-in v2 artifacts have their own schema. Existing v1 contracts stay closed.
ajv.addSchema(JSON.parse(readFileSync(new URL('../../../contracts/v2/TumorResearchResult.schema.json', import.meta.url), 'utf8')));

function semanticErrors(name, data, path = '') {
  const errors = [];
  const fail = message => errors.push({ instancePath: path, keyword: 'semantic', message });
  if (name === 'NormalizedMutation') {
    if (data.endPosition !== data.position + data.referenceAllele.length - 1) fail('Reference interval does not match allele length');
    if (data.referenceAllele === data.alternateAllele) fail('Alleles must differ');
    const r = data.referenceAllele.length, a = data.alternateAllele.length;
    if (data.variantType === 'SBS' && (r !== 1 || a !== 1)) fail('SBS requires single-base alleles');
    if (data.variantType === 'MNV' && (r !== a || r < 2)) fail('MNV requires equal multi-base alleles');
    if (['INS', 'DEL'].includes(data.variantType) && (data.referenceAllele[0] !== data.alternateAllele[0] || (data.variantType === 'INS' ? r !== 1 || a <= r : a !== 1 || r <= a))) fail('Indels require minimal VCF anchor representation');
    if (data.totalReadDepth !== null && [data.referenceReadCount, data.alternateReadCount].some(x => x !== null && x > data.totalReadDepth)) fail('Read counts exceed total depth');
  }
  if (name === 'CopyNumberSegment') {
    if (data.startPosition > data.endPosition) fail('Reversed interval');
    if (data.minorCopyNumber !== null && data.majorCopyNumber !== null && data.minorCopyNumber > data.majorCopyNumber) fail('Minor copy number exceeds major');
    if ([data.totalCopyNumber, data.minorCopyNumber, data.majorCopyNumber].every(x => x !== null) && Math.abs(data.totalCopyNumber - data.minorCopyNumber - data.majorCopyNumber) > 1e-6) fail('Copy numbers must sum to total');
  }
  if (name === 'KnowledgeGraph') {
    const ids = new Set(data.nodes.map(node => node.id));
    if (ids.size !== data.nodes.length) fail('Duplicate node IDs');
    if (new Set(data.edges.map(edge => edge.id)).size !== data.edges.length) fail('Duplicate edge IDs');
    for (const edge of data.edges) if (!ids.has(edge.source) || !ids.has(edge.target)) fail('Edge references missing node');
  }
  if (name === 'MutationProfile') {
    const samples = new Map(data.sampleMetadata.map(sample => [sample.sampleId, sample]));
    if (samples.size !== data.sampleMetadata.length) fail('Duplicate sample IDs');
    if (new Set(data.mutations.map(mutation => mutation.mutationId)).size !== data.mutations.length) fail('Duplicate mutation IDs');
    for (const sample of data.sampleMetadata) if (sample.caseId !== data.caseId) fail('Sample belongs to another case');
    for (const record of [...data.mutations, ...data.copyNumberSegments]) if (!samples.has(record.sampleId) || samples.get(record.sampleId).genomeBuild !== record.genomeBuild) fail('Unknown sample or mismatched genome build');
  }
  if (name === 'ResistanceResult') for (const row of data.relationships) {
    if (row.status !== 'SUPPORTED' && (row.score !== null || row.supportingEvidenceIds.length)) fail('Unknown relationships cannot invent scores or evidence');
    if (row.status === 'SUPPORTED' && row.score === null) fail('Supported relationship requires score');
  }
  if (name === 'ClonalResult') {
    const clones = new Map(data.clones.map(clone => [clone.cloneId, clone]));
    if (clones.size !== data.clones.length) fail('Duplicate clone IDs');
    let sum = 0;
    for (const clone of data.clones) {
      sum += clone.exclusivePopulationFraction ?? 0;
      const seen = new Set([clone.cloneId]);
      let parent = clone.parentCloneId;
      while (parent !== null) {
        if (!clones.has(parent) || seen.has(parent)) { fail('Invalid or cyclic clone parent reference'); break; }
        seen.add(parent); parent = clones.get(parent).parentCloneId;
      }
    }
    if (sum > 1 + 1e-6) fail('Exclusive fractions exceed one');
    for (const tree of data.alternativeTrees) {
      const parents = new Map();
      for (const edge of tree.edges) {
        if (!clones.has(edge.parentCloneId) || !clones.has(edge.childCloneId) || parents.has(edge.childCloneId)) fail('Invalid alternative tree relationship');
        parents.set(edge.childCloneId, edge.parentCloneId);
      }
      for (const child of parents.keys()) {
        const seen = new Set([child]); let parent = parents.get(child);
        while (parent !== undefined) { if (seen.has(parent)) { fail('Cyclic alternative tree'); break; } seen.add(parent); parent = parents.get(parent); }
      }
    }
  }
  if (name === 'SimulationResult' || name === 'SimulationRequest') {
    if (data.timePoints.some((value, index, array) => index > 0 && value <= array[index - 1])) fail('Time points must increase');
    for (const schedule of data.hypotheticalTherapySchedule) if (schedule.startTime > schedule.endTime) fail('Reversed therapy interval');
    if (name === 'SimulationResult' && (data.totalTumourBurden.length !== data.timePoints.length || data.populationTrajectories.some(row => row.values.length !== data.timePoints.length))) fail('Trajectory length mismatch');
    if (name === 'SimulationResult' && data.simulatedControl) {
      const {totalTumourBurden, populationTrajectories} = data.simulatedControl;
      if (totalTumourBurden.length !== data.timePoints.length || populationTrajectories.length !== data.populationTrajectories.length
        || populationTrajectories.some((row,index) => row.values.length !== data.timePoints.length
          || row.cloneId !== data.populationTrajectories[index].cloneId || row.values[0] !== data.populationTrajectories[index].values[0])) fail('Control trajectories must share the treatment grid and initial clone populations');
    }
  }
  if (name === 'PredictionResult' && data.classProbabilities.length) {
    if (new Set(data.classProbabilities.map(row => row.classId)).size !== data.classProbabilities.length || Math.abs(data.classProbabilities.reduce((sum, row) => sum + row.probability, 0) - 1) > 1e-6) fail('Class probabilities must be unique and sum to one');
  }
  if (name === 'ModuleResult') {
    if (data.status === 'COMPLETED' && data.errors.length) fail('Completed module cannot contain errors');
    if (['COMPLETED', 'FAILED', 'SKIPPED', 'CANCELLED'].includes(data.status) && data.completedAt === null) fail('Terminal module requires completedAt');
  }
  if (name === 'AnalysisResult') {
    const names = ['annotations','signatures','pathways','prediction','explainability','clonalEvolution','resistanceForecast','clinicalEvidence','knowledgeGraph','cohortComparison'];
    const modules = names.map(key => data[key]);
    if (data.status === 'COMPLETED' && modules.some(module => module?.status !== 'COMPLETED')) fail('Completed analysis has unavailable modules');
    if (data.status === 'PARTIALLY_COMPLETED' && (!modules.some(module => module?.status === 'COMPLETED') || !modules.some(module => module && ['FAILED', 'SKIPPED', 'CANCELLED'].includes(module.status)))) fail('Partial analysis requires completed and unavailable modules');
    if (['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'].includes(data.status) && data.timestamps.completedAt === null) fail('Terminal analysis requires completedAt');
    for (const key of names) if (data[key] && (data[key].module !== key || data[key].analysisId !== data.analysisId)) fail('Module identity mismatch');
  }
  // Traverse schema refs, including typed ModuleResult data, for nested invariants.
  function walk(schema, value, location) {
    if (!schema || value === null || value === undefined) return;
    if (schema.$ref?.startsWith('#/')) {
      const target = schema.$ref.slice(2).split('/').reduce((node, part) =>
        node[part.replace(/~1/g, '/').replace(/~0/g, '~')], rootSchema);
      walk(target, value, location);
      return;
    }
    if (schema.$ref) { errors.push(...semanticErrors(schema.$ref.replace('.schema.json', ''), value, location)); return; }
    if (schema.anyOf) for (const branch of schema.anyOf) if (branch.type !== 'null') walk(branch, value, location);
    if (schema.properties && typeof value === 'object') for (const [key, child] of Object.entries(schema.properties)) walk(child, value[key], `${location}/${key}`);
    if (schema.items && Array.isArray(value)) value.forEach((item, index) => walk(schema.items, item, `${location}/${index}`));
  }
  const rootSchema = ajv.getSchema(`${name}.schema.json`).schema;
  for (const [key, child] of Object.entries(rootSchema.properties ?? {})) walk(child, data[key], `${path}/${key}`);
  if (name === 'ModuleResult' && data.status === 'COMPLETED') {
    const branch = rootSchema.allOf.find(item => item.if.properties.module?.const === data.module);
    walk(branch.then.properties.data, data.data, `${path}/data`);
  }
  return errors;
}

export function validateContract(name, data) {
  const validator = ajv.getSchema(`${name}.schema.json`);
  if (!validator) throw new Error(`Unknown contract: ${name}`);
  const valid = validator(data);
  const errors = valid ? semanticErrors(name, data) : structuredClone(validator.errors);
  return { valid: errors.length === 0, errors };
}
