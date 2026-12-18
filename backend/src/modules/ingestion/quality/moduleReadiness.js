// Input requirements of implemented adapters. Resource checks are live, never saved at import.
export function evaluateModuleReadiness(profile) {
  const ms = profile.mutations, samples = profile.sampleMetadata;
  const missing = Object.fromEntries(['annotations', 'signatures', 'pathways', 'prediction', 'clonalEvolution', 'resistanceForecast', 'clinicalEvidence', 'knowledgeGraph', 'cohortComparison'].map(id => [id, []]));
  if (!ms.length) for (const fields of Object.values(missing)) fields.push('mutations');
  if (samples.length !== 1) for (const id of ['signatures', 'cohortComparison']) missing[id].push('one bulk sample');
  if (!samples.length) missing.clonalEvolution.push('at least one bulk sample');
  if (samples[0]?.sequencingType !== 'WGS') missing.signatures.push('explicit whole-genome sequencing (WGS) declaration');
  if (!ms.some(m => m.variantType === 'SBS')) missing.signatures.push('eligible single-base substitutions');
  if (ms.some(m => m.filters?.length && m.filters.join(',') !== 'PASS')) {
    missing.signatures.push('resolved variant filters'); missing.clonalEvolution.push('resolved variant filters');
  }
  if (!ms.every(m => Number.isFinite(m.vaf) && m.vaf >= 0 && m.vaf <= 1)) missing.clonalEvolution.push('complete VAF coverage');
  if (!ms.every(m => {
    if (Number.isFinite(m.totalCopyNumber) && m.totalCopyNumber > 0) return true;
    const segments = (profile.copyNumberSegments ?? []).filter(s => s.sampleId === m.sampleId && s.genomeBuild === m.genomeBuild && s.chromosome === m.chromosome && s.startPosition <= m.position && s.endPosition >= m.endPosition);
    return segments.length === 1 && Number.isFinite(segments[0].totalCopyNumber) && segments[0].totalCopyNumber > 0;
  })) missing.clonalEvolution.push('unambiguous total copy-number coverage');
  if (!ms.every(m => /^(?:[1-9]|1[0-9]|2[0-2])$/.test(m.chromosome))) missing.clonalEvolution.push('autosomal mutations supported by the clonal model');
  if (!samples.every(s => s?.tumourPurity > 0 && s.tumourPurity <= 1)) missing.clonalEvolution.push('tumour purity in (0, 1]');
  const result = Object.fromEntries(Object.entries(missing).map(([id, fields]) => [id, {
    status: fields.length ? 'BLOCKED' : 'INPUT_READY',
    availablePrerequisites: ['contract-valid coordinates', 'declared reference assembly'],
    missingPrerequisites: fields,
    warnings: ['Input readiness does not establish scientific validity or execution success.'],
    explanation: fields.length ? 'Supply the listed measured inputs in this visualiser.' : 'Inputs accepted; service resources and configuration are checked at run time.',
  }]));
  if (samples.length === 1 && !missing.clonalEvolution.length && !ms.every(m => Number.isFinite(samples[0]?.metadata?.clonality?.mutationMultiplicities?.[m.mutationId]))) {
    result.clonalEvolution.status = 'CONFIGURATION_REQUIRED';
    result.clonalEvolution.missingPrerequisites = ['explicit mutation multiplicity'];
  }
  result.resistanceForecast.status = 'CONFIGURATION_REQUIRED';
  result.resistanceForecast.missingPrerequisites = ['drug IDs'];
  result.resistanceForecast.explanation = 'Clonal inference runs upstream. Quantitative scores require matched response assays; otherwise results explicitly remain UNKNOWN.';
  result.genomicEnrichment = result.annotations;
  return result;
}
