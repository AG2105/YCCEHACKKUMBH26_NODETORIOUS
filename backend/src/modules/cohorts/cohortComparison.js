import {ExecutionFailure} from '../analysis/state.js';

const MAX_PROFILE_GENES=250;
const MAX_CANCER_GROUPS=20;
const Z_95=1.959963984540054;

const normalizeGene=value=>{
 if(typeof value!=='string')return '';
 const gene=value.trim().toUpperCase();
 return /^[A-Z0-9][A-Z0-9_.-]*$/.test(gene)&&!['NA','N/A','UNKNOWN'].includes(gene)?gene:'';
};
const isEnsemblIdentifier=value=>/^ENS[A-Z]*[GTP]\d+/i.test(value);

function median(values){
 const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

function wilsonInterval(successes,total){
 const proportion=successes/total,zSquared=Z_95**2,denominator=1+zSquared/total;
 const center=(proportion+zSquared/(2*total))/denominator;
 const radius=Z_95*Math.sqrt((proportion*(1-proportion)+zSquared/(4*total))/total)/denominator;
 return {lower:Math.max(0,center-radius),upper:Math.min(1,center+radius)};
}

function symbolsFromAnnotation(identifiers=[]){
 return identifiers.map(normalizeGene).filter(value=>value&&!isEnsemblIdentifier(value));
}

export function extractProfileGenes(profile,annotationResults=[]){
 if(profile.sampleMetadata.length!==1)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
 const annotations=new Map(annotationResults.map(result=>[result.mutationId,result]));
 const genes=new Set();let mappedMutationCount=0;
 for(const mutation of profile.mutations){
  const direct=normalizeGene(mutation.gene);
  const symbols=direct&&!isEnsemblIdentifier(direct)?[direct]:symbolsFromAnnotation(annotations.get(mutation.mutationId)?.geneIdentifiers);
  if(symbols.length)mappedMutationCount++;
  for(const symbol of symbols)genes.add(symbol);
 }
 if(!genes.size)throw new ExecutionFailure('MISSING_INPUT_FIELDS');
 if(genes.size>MAX_PROFILE_GENES)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
 return {
  variantRecordCount:profile.mutations.length,
  mappedVariantCount:mappedMutationCount,
  unmappedVariantCount:profile.mutations.length-mappedMutationCount,
  uniqueObservedGeneCount:genes.size,
  genes:[...genes].sort(),
 };
}

function addPatient(group,row){
 const patient=group.patients.get(row.groupId)??new Set();
 for(const value of row.genes??[]){
  const gene=normalizeGene(value);
  if(gene)patient.add(gene);
 }
 group.patients.set(row.groupId,patient);
}

function summarizeGroup(group,profileGenes){
 const patients=[...group.patients.values()];
 const comparisons=patients.map(genes=>{
  let shared=0;
  for(const gene of profileGenes)if(genes.has(gene))shared++;
  const union=profileGenes.size+genes.size-shared;
  return {shared,jaccard:union?shared/union:0,recordedGeneCount:genes.size};
 });
 const similarities=comparisons.map(item=>item.jaccard);
 const genePrevalence=[...profileGenes].sort().map(gene=>{
  const carriers=patients.reduce((count,genes)=>count+Number(genes.has(gene)),0);
  const interval=wilsonInterval(carriers,patients.length);
  return {gene,carrierCount:carriers,denominator:patients.length,prevalence:carriers/patients.length,confidenceInterval95:interval};
 });
 return {
  cancerType:group.cancerType,
  patientCount:patients.length,
  meanJaccard:similarities.reduce((sum,value)=>sum+value,0)/similarities.length,
  medianJaccard:median(similarities),
  maximumJaccard:Math.max(...similarities),
  meanSharedGeneCount:comparisons.reduce((sum,item)=>sum+item.shared,0)/comparisons.length,
  meanRecordedGeneCount:comparisons.reduce((sum,item)=>sum+item.recordedGeneCount,0)/comparisons.length,
  medianRecordedGeneCount:median(comparisons.map(item=>item.recordedGeneCount)),
  genePrevalence,
 };
}

export function summarizeCohortDataset({manifest,samples},profileGenes){
 const groups=new Map(),eligiblePatients=new Set(),heldOutPatients=new Set();
 let eligibleSampleCount=0;
 for(const row of samples){
  if(row.split==='held_out'){
   heldOutPatients.add(row.groupId);
   continue;
  }
  eligibleSampleCount++;
  eligiblePatients.add(row.groupId);
  const cancerType=typeof row.cancerType==='string'&&row.cancerType.trim()?row.cancerType.trim():null;
  const groupKey=cancerType?.toLocaleLowerCase()??'';
  if(!groups.has(groupKey))groups.set(groupKey,{cancerType,patients:new Map()});
  addPatient(groups.get(groupKey),row);
 }
 if(groups.size>MAX_CANCER_GROUPS)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
 const cancerGroups=[...groups.values()].map(group=>summarizeGroup(group,profileGenes)).sort((a,b)=>
  (a.cancerType??'').localeCompare(b.cancerType??''));
 return {
  datasetId:manifest.datasetId,
  version:manifest.version,
  sourceVersion:manifest.sourceVersion,
  sourceUrl:manifest.sourceUrl,
  coverageScope:manifest.coverage.scope,
  eligibleSampleCount,
  eligiblePatientCount:eligiblePatients.size,
  excludedHeldOutPatientCount:heldOutPatients.size,
  cancerGroups,
 };
}

export function buildCohortComparison({profileSummary,datasets}){
 const comparisons=datasets.flatMap(dataset=>dataset.cancerGroups.map(group=>({
  cohortId:`${dataset.datasetId}@${dataset.version}:${group.cancerType??'unspecified'}`,
  value:group.meanJaccard,
 }))).sort((a,b)=>b.value-a.value||a.cohortId.localeCompare(b.cohortId));
 const warnings=[
  {code:'NOT_DIAGNOSTIC',message:'Cohort similarity cannot determine whether a person or specimen is cancerous or benign.'},
  {code:'RECORDED_VARIANTS_ONLY',message:'Reference cohorts contain recorded variants only; unrecorded genes are not confirmed wild type.'},
  {code:'HELD_OUT_EXCLUDED',message:'Held-out reference patients were excluded from comparisons.'},
  {code:'ASSAY_COVERAGE_UNKNOWN',message:'Gene callability and assay coverage are not harmonized; similarity and prevalence are descriptive only.'},
 ];
 if(profileSummary.unmappedVariantCount)warnings.push({
  code:'UNMAPPED_VARIANTS',
  message:`${profileSummary.unmappedVariantCount} profile variants had no usable gene symbol and were excluded from gene-level comparison.`,
 });
 if(datasets.some(dataset=>dataset.coverageScope==='bounded_subset'))warnings.push({
  code:'BOUNDED_REFERENCE_SUBSET',
  message:'At least one comparison uses a bounded reference subset and may not represent the full source cohort.',
 });
 if(datasets.some(dataset=>dataset.cancerGroups.some(group=>group.patientCount<20)))warnings.push({
  code:'SMALL_COHORT_GROUP',
  message:'Some cancer-type groups contain fewer than 20 patients; their descriptive metrics are especially unstable.',
 });
 return {
  datasetVersion:datasets.length===1?datasets[0].version:'multiple',
  metric:'MEAN_JACCARD_OVER_RECORDED_MUTATED_GENES',
  comparisons,
  profileSummary:{
   variantRecordCount:profileSummary.variantRecordCount,
   mappedVariantCount:profileSummary.mappedVariantCount,
   unmappedVariantCount:profileSummary.unmappedVariantCount,
   uniqueObservedGeneCount:profileSummary.uniqueObservedGeneCount,
  },
  datasets,
  warnings,
 };
}
