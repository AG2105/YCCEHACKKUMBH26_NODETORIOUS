import { Buffer } from 'node:buffer';
import { assertInput } from '../profiles/persistence.errors.js';
import { validateContract } from '../../contracts/validator.js';
import { provenance } from '../analysis/scientificAdapters.js';
const names=['annotations','signatures','pathways','prediction','explainability','clonalEvolution','resistanceForecast','clinicalEvidence','knowledgeGraph','cohortComparison'];
const iso=value=>value?new Date(value).toISOString():null;
// Reused artifacts stay immutable. The report creates an identity projection and records the source ID.
export function projectArtifact(artifact,analysisId) {
 const copy=structuredClone(artifact),origin=copy.analysisId;copy.analysisId=analysisId;
 if(copy.data&&!Array.isArray(copy.data)&&copy.data.analysisId)copy.data.analysisId=analysisId;
 if(origin!==analysisId)copy.provenance.notes.push(`Reused immutable artifact originally from ${origin}`);
 return copy;
}
export async function consolidate(service,id,{maxBytes=33554432}={}) {
 const run=await service.get(id),header=await service.profiles.ready(run.profileId);
 const result={schemaVersion:'1.0.0',analysisId:id,profileId:run.profileId,status:run.status,mutationOverview:{mutationCount:header.mutationCount,sampleCount:header.sampleMetadata.length,genomeBuilds:[...new Set(header.sampleMetadata.map(s=>s.genomeBuild))]},dataQuality:header.dataQuality,warnings:[...run.warnings],provenance:provenance(),timestamps:{createdAt:iso(run.createdAt),startedAt:iso(run.startedAt),completedAt:iso(run.completedAt)}};
 let bytes=0;
 for(const name of names) {
  const slot=run.slots.find(s=>s.moduleId===name);
  if(!slot){result[name]={schemaVersion:'1.0.0',analysisId:id,module:name,moduleVersion:service.registry.get(name)?.moduleVersion??'unregistered',status:'SKIPPED',data:null,warnings:[{code:'NOT_REQUESTED',message:'Module not included in this execution plan'}],errors:[],startedAt:null,completedAt:new Date().toISOString(),durationMs:null,provenance:provenance()};continue;}
  if(slot.status==='COMPLETED'&&slot.artifactId){const artifact=await service.readArtifact(slot.artifactId);result[name]=projectArtifact(artifact,id);result.provenance.sources.push(...artifact.provenance.sources);}
  else result[name]={schemaVersion:'1.0.0',analysisId:id,module:name,moduleVersion:slot.moduleVersion,status:slot.status,data:null,warnings:slot.warnings??[],errors:slot.status==='FAILED'&&!(slot.errors?.length)?[{code:'MODULE_FAILED',message:'Module failed',details:[]}]:slot.errors??[],startedAt:iso(slot.startedAt),completedAt:iso(slot.completedAt),durationMs:slot.durationMs??null,provenance:provenance()};
  bytes+=Buffer.byteLength(JSON.stringify(result[name]));assertInput(bytes<=maxBytes,'Report exceeds limit; retrieve individual module results',413,'UNSUPPORTED_INPUT');
 }
 result.provenance.sources=[...new Map(result.provenance.sources.map(s=>[JSON.stringify(s),s])).values()];
 // v1 excludes simulation; it remains available via the typed module endpoint and report sidecar.
 if(run.status==='COMPLETED'&&names.some(n=>result[n].status!=='COMPLETED'))result.status='PARTIALLY_COMPLETED';
 assertInput(validateContract('AnalysisResult',result).valid,'Consolidated result failed validation',500,'INTERNAL_ERROR');
 assertInput(Buffer.byteLength(JSON.stringify(result))<=maxBytes,'Report exceeds limit',413,'UNSUPPORTED_INPUT');
 return result;
}
export async function summary(service,id) {
 const run=await service.get(id),profile=await service.profiles.getProfile(run.profileId);
 return {schemaVersion:'1.0.0',analysisId:id,profileId:run.profileId,status:run.status,progress:run.progress,successfulCoverage:run.successfulCoverage,mutationOverview:{mutationCount:profile.mutationCount,sampleCount:profile.sampleMetadata.length},modules:run.slots.map(s=>({module:s.moduleId,status:s.status,skipReason:s.skipReason,artifactId:s.artifactId,reusedFrom:s.reusedFrom??null,errors:s.errors,warnings:s.warnings})),capabilities:service.registry.list().map(m=>({module:m.id,implemented:m.available,moduleVersion:m.moduleVersion})),researchOnly:true};
}
