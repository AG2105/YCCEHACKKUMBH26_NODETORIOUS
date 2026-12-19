import { z } from 'zod';
import { EnsemblVepClient } from '../../integrations/ensembl/vepClient.js';
import { MlClient } from '../../clients/ml.js';
import { ExecutionFailure } from './state.js';
export const provenance=(sources=[])=>({schemaVersion:'1.0.0',sources,softwareVersion:'integration-1',notes:['Research computation; uncalibrated outputs are not treatment recommendations']});
export function envelope(context,version,data,sources=[]) {
 return {schemaVersion:'1.0.0',analysisId:context.analysisId,module:context.moduleId,moduleVersion:version,status:'COMPLETED',data,warnings:[],errors:[],startedAt:new Date().toISOString(),completedAt:new Date().toISOString(),durationMs:0,provenance:provenance(sources)};
}
export function clonalReadiness({profile}) {
 if(profile.sampleMetadata.length!==1 || !profile.mutations.length)return {ready:false,reason:'MISSING_INPUT_FIELDS'};
 const sample=profile.sampleMetadata[0],mult=sample.metadata?.clonality?.mutationMultiplicities;
 const ready=sample.tumourPurity>0 && sample.tumourPurity<=1 && mult && profile.mutations.every(m=> {
  const segments=profile.copyNumberSegments.filter(s=>s.sampleId===m.sampleId&&s.genomeBuild===m.genomeBuild&&s.chromosome===m.chromosome&&s.startPosition<=m.position&&s.endPosition>=m.endPosition);
  const cn=m.totalCopyNumber??(segments.length===1?segments[0].totalCopyNumber:null);
  return /^(?:[1-9]|1[0-9]|2[0-2])$/.test(m.chromosome)&&m.vaf!==null&&cn>0&&Number.isFinite(mult[m.mutationId])&&mult[m.mutationId]>0&&mult[m.mutationId]<=cn&&(!m.filters.length||m.filters.join(',')==='PASS');
 });return {ready:Boolean(ready),reason:'MISSING_INPUT_FIELDS'};
}
export function registerScientificAdapters(registry,{includeClonal=true,vep=new EnsemblVepClient(),clonal=new MlClient(process.env.CLONAL_ML_SERVICE_URL??'http://localhost:8002',{expectedVersion:'0.1.0',expectedService:'clonal-ml'}),signature=new MlClient(process.env.SIGNATURE_ML_SERVICE_URL??'http://localhost:8001',{expectedVersion:'1.0.0',expectedService:'signature-pathway-ml'})}={}) {
 const policy={idempotent:true,maxAttempts:1,timeoutMs:125000};
 registry.register('annotations',{...policy,moduleVersion:'vep-canonical-1',hardDependencies:[],optionalDependencies:[],readiness:({profile})=>({ready:profile.mutations.length>0,reason:'MISSING_INPUT_FIELDS'}),handler:async c=>{
  const data=[];let received=0;
  for(const sample of c.profile.sampleMetadata){
   const mutations=c.profile.mutations.filter(m=>m.sampleId===sample.sampleId);
   const records=await vep.annotateMutations(mutations,sample.genomeBuild,{signal:c.signal});
   for(const m of mutations){const record=records.get(m.mutationId)?.vepRecord,ts=record?.transcript_consequences??[];if(record)received++;
    data.push({schemaVersion:'1.0.0',mutationId:m.mutationId,geneIdentifiers:[...new Set(ts.flatMap(t=>[t.gene_id,t.gene_symbol]).filter(Boolean))],transcriptAnnotations:ts.filter(t=>t.transcript_id).map(t=>({transcriptId:t.transcript_id,consequences:t.consequence_terms??[]})),variantConsequences:[...new Set(ts.flatMap(t=>t.consequence_terms??[]))],proteinAnnotations:ts.filter(t=>t.protein_id).map(t=>({proteinId:t.protein_id,change:t.hgvsp??null})),functionalAnnotations:[],sourceReferences:record?[{database:'Ensembl VEP',recordId:null,url:'https://rest.ensembl.org/',datasetVersion:null,retrievedAt:new Date().toISOString()}]:[],annotationWarnings:record?[]:[{code:'ANNOTATION_UNAVAILABLE',message:'No provider annotation; original profile retained'}]});
   }
   await c.reportProgress?.({percentage:Math.round(90*data.length/c.profile.mutations.length),stage:'executing'});
  }
  if(!received)throw new ExecutionFailure('SERVICE_UNAVAILABLE',true);
  const result=envelope(c,'vep-canonical-1',data,data.flatMap(a=>a.sourceReferences));if(received<data.length)result.warnings=[{code:'PARTIAL_ANNOTATION',message:'Some annotations unavailable; see each mutation warning'}];return result;
 }});
 const request=c=>({schemaVersion:'1.0.0',analysisId:c.analysisId,profile:c.profile});
 const healthy=async(client,check)=>{const readiness=check();if(!readiness.ready)return readiness;try{await client.health();return readiness;}catch{return {ready:false,reason:'SERVICE_UNAVAILABLE'};}};
 if(includeClonal){
 registry.register('clonalEvolution',{...policy,moduleVersion:'param-clonal-adapter-1',hardDependencies:[],optionalDependencies:[],readiness:c=>healthy(clonal,()=>clonalReadiness(c)),handler:async c=>{
  await c.reportProgress?.({percentage:10,stage:'executing'});const initial=await clonal.execute('/clonality/infer','ProfileAnalysisRequest','ClonalResult',request(c),c);
  await c.reportProgress?.({percentage:60,stage:'executing'});const data=await clonal.execute('/phylogeny/reconstruct','ClonalRequest','ClonalResult',{schemaVersion:'1.0.0',analysisId:c.analysisId,profile:c.profile,clonalResult:initial},c);return envelope(c,'param-clonal-adapter-1',data);
 }});
 registry.register('resistanceForecast',{...policy,moduleVersion:'param-resistance-adapter-1',hardDependencies:['clonalEvolution'],optionalDependencies:['clinicalEvidence'],parameters:z.object({drugIds:z.array(z.string().min(1)).max(100)}).strict(),readiness:()=>healthy(clonal,()=>({ready:true})),handler:async c=>{
  const data=await clonal.execute('/resistance/forecast','ResistanceRequest','ResistanceResult',{schemaVersion:'1.0.0',analysisId:c.analysisId,profile:c.profile,clonalResult:c.dependencyArtifacts.clonalEvolution.data,drugIds:c.configuration.drugIds,clinicalEvidence:c.dependencyArtifacts.clinicalEvidence?.data??[]},c);return envelope(c,'param-resistance-adapter-1',data);
 }});
 registry.register('simulation',{...policy,moduleVersion:'param-simulation-adapter-1',hardDependencies:['clonalEvolution','resistanceForecast'],optionalDependencies:[],parameters:z.object({scenarioConfiguration:z.record(z.string(),z.unknown()),hypotheticalTherapySchedule:z.array(z.unknown()),timePoints:z.array(z.number()),timeUnit:z.literal('days'),exclusivePopulationFractions:z.record(z.string(),z.number().min(0).max(1))}).strict(),readiness:()=>healthy(clonal,()=>({ready:true})),handler:async c=>{
  const clone=structuredClone(c.dependencyArtifacts.clonalEvolution.data),fractions=c.configuration.exclusivePopulationFractions;
  if(Object.keys(fractions).length!==clone.clones.length || clone.clones.some(x=>!Object.hasOwn(fractions,x.cloneId)))throw new ExecutionFailure('VALIDATION_ERROR');
  for(const x of clone.clones)x.exclusivePopulationFraction=fractions[x.cloneId];
  const configuration={...c.configuration};delete configuration.exclusivePopulationFractions;
  const data=await clonal.execute('/simulation/run','SimulationRequest','SimulationResult',{schemaVersion:'1.0.0',analysisId:c.analysisId,clonalResult:clone,resistanceResult:c.dependencyArtifacts.resistanceForecast.data,researchOnly:true,...configuration},c);return envelope(c,'param-simulation-adapter-1',data);
 }});
 }
 if(process.env.SIGNATURE_ML_ENABLED!=='false')registry.register('signatures',{...policy,moduleVersion:'cosmic-sbs-adapter-1',hardDependencies:[],optionalDependencies:[],readiness:async({profile})=>{
  if(profile.sampleMetadata.length!==1 || profile.sampleMetadata[0].sequencingType!=='WGS' || !profile.mutations.some(m=>m.variantType==='SBS') || profile.mutations.some(m=>m.filters.length&&m.filters.join(',')!=='PASS'))return {ready:false,reason:'UNSUPPORTED_CONFIGURATION'};
  try{const h=await signature.capabilities();return {ready:h.signatures===true&&h.referenceBuilds?.includes(profile.sampleMetadata[0]?.genomeBuild),reason:'MISSING_REFERENCE_RESOURCE'};}catch{return {ready:false,reason:'SERVICE_UNAVAILABLE'};}
 },handler:async c=>envelope(c,'cosmic-sbs-adapter-1',await signature.execute('/api/v1/signatures/analyze','ProfileAnalysisRequest','SignatureResult',request(c),c))});
 return registry;
}
