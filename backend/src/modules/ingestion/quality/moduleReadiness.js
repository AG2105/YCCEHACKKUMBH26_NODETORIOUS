export function evaluateModuleReadiness(profile) {
  const ms=profile.mutations, samples=profile.sampleMetadata;
  const specs={ signatures:['reference sequence context','validated fitting threshold/catalog'], pathways:['reference network'], clonalEvolution:[], resistanceForecast:['clonal inference output','drug sensitivity data/model'], genomicEnrichment:[], clinicalEvidence:[] };
  if(!ms.some(m=>m.variantType==='SBS')) specs.signatures.push('eligible single-base substitutions');
  if(!ms.some(m=>m.gene)) specs.pathways.push('gene annotations (eligible coordinates available for future enrichment)');
  if(!ms.every(m=>m.vaf!==null)) specs.clonalEvolution.push('complete VAF coverage');
  if(!ms.every(m=>m.referenceReadCount!==null&&m.alternateReadCount!==null)) specs.clonalEvolution.push('allele-specific read counts');
  if(!ms.every(m=>m.totalCopyNumber!==null)) specs.clonalEvolution.push('total copy-number coverage');
  if(!samples.every(sample=>sample.tumourPurity!==null)) specs.clonalEvolution.push('tumour purity for every selected sample');
  if(!samples.some(sample=>sample.cancerType)) specs.clinicalEvidence.push('cancer type');
  if(!ms.some(m=>m.gene && m.proteinChange)) specs.clinicalEvidence.push('gene and protein variant annotations');
  return Object.fromEntries(Object.entries(specs).map(([key,missing])=>[key,{status:missing.length?'BLOCKED':'INPUT_READY',availablePrerequisites:['contract-valid coordinates','declared reference assembly',...(ms.some(m=>m.gene)?['gene annotations']:[])],missingPrerequisites:missing,warnings:['Input readiness does not establish scientific validity or execution success.'],explanation:missing.length?'Additional inputs or downstream resources are required.':'Minimum input fields available; downstream validation still required.'}]));
}
