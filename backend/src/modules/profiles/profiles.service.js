import {Buffer} from 'node:buffer';
import {performance} from 'node:perf_hooks';
import {createHash,randomUUID} from 'node:crypto';
import {caseService} from '../cases/cases.service.js';
import {caseIdSchema,profileIdSchema,paginationSchema,mutationQuerySchema} from '../cases/cases.validation.js';
import {normalizeMutationFile} from '../ingestion/ingestion.service.js';
import {validateContract} from '../../contracts/validator.js';
import {assertInput,PersistenceError} from './persistence.errors.js';
const VERSION='ingestion-1';
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;}
const hash=value=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const pageResult=(items,total,q)=>({items,pagination:{page:q.page,limit:q.limit,total}});
export function persistenceLimits(env=process.env){return {batchSize:Number(env.PERSISTENCE_BATCH_SIZE??500),reconstructRecords:Number(env.PROFILE_RECONSTRUCT_MAX_RECORDS??100000),reconstructBytes:Number(env.PROFILE_RECONSTRUCT_MAX_BYTES??134217728)};}
export const profileSummary=p=>({profileId:p.profileId,caseId:p.caseId,status:p.status,schemaVersion:p.schemaVersion,genomeBuild:p.genomeBuild,mutationCount:p.mutationCount,segmentCount:p.segmentCount,mutationFileSha256:p.mutationFileSha256,copyNumberFileSha256:p.copyNumberFileSha256,configurationFingerprint:p.configurationFingerprint,ingestionVersion:p.ingestionVersion,createdAt:p.createdAt,updatedAt:p.updatedAt});
export function profileService(models,config={}){
 const {Case,MutationProfile,Mutation,CopyNumberSegment,ProfileArtifact}=models;
 const cases=caseService(models),limits={...persistenceLimits(),...config};
 assertInput(Number.isInteger(limits.batchSize)&&limits.batchSize>=1&&limits.batchSize<=1000,'Invalid persistence batch size');
 async function ready(id){profileIdSchema.parse(id);const p=await MutationProfile.findOne({profileId:id,status:'READY'}).lean();assertInput(p,'Ready profile not found',404,'NOT_FOUND');return p;}
 async function cleanup(id){await Mutation.deleteMany({profileId:id});await CopyNumberSegment.deleteMany({profileId:id});await ProfileArtifact.deleteMany({profileId:id});}
 async function batches(Model,records,map){for(let i=0;i<records.length;i+=limits.batchSize)await Model.insertMany(records.slice(i,i+limits.batchSize).map((record,j)=>map(record,i+j)),{ordered:true});}
 function artifacts(id,result){const chunks=[];for(const [kind,records] of [['provenance',result.provenance??[]],['diagnostics',result.quality?.diagnostics??[]],['sidecars',[{missingColumns:result.missingColumns??[],warnings:result.warnings??[]}]]]){let payload=[],size=2,ordinal=0;for(const r of records){const length=bytes(r);assertInput(length<=524288,'Individual provenance artifact exceeds supported size');if(size+length>524288&&payload.length){chunks.push({profileId:id,kind,ordinal:ordinal++,payload});payload=[];size=2;}payload.push(r);size+=length+1;}if(payload.length)chunks.push({profileId:id,kind,ordinal,payload});}return chunks;}
 async function acquire(caseId){const token=randomUUID();const c=await Case.findOneAndUpdate({caseId,status:'ACTIVE',importLease:null},{$set:{importLease:{token,acquiredAt:new Date()}}},{returnDocument:'after'}).lean();if(!c){const current=await cases.getRecord(caseId);throw new PersistenceError(current.status==='ARCHIVED'?'Archived cases cannot accept imports':'Case import already in progress; retry later',409,'SERVICE_UNAVAILABLE');}return token;}
 async function release(caseId,token){await Case.updateOne({caseId,'importLease.token':token},{$set:{importLease:null}});}
 async function persistMutationProfile(caseId,result){
  caseIdSchema.parse(caseId);
  const canonical=result.profile;
  assertInput(canonical?.caseId===caseId&&canonical.sampleMetadata?.length>=1
   &&canonical.sampleMetadata.length<=16
   &&new Set(canonical.sampleMetadata.map(sample=>sample.sampleId)).size===canonical.sampleMetadata.length
   &&canonical.sampleMetadata.every(sample=>sample.caseId===caseId),
  'Profile must belong to the selected case and contain 1–16 distinct samples');
  const sampleIds=new Set(canonical.sampleMetadata.map(sample=>sample.sampleId));
  assertInput(canonical.mutations.every(mutation=>sampleIds.has(mutation.sampleId))
   &&canonical.copyNumberSegments.every(segment=>sampleIds.has(segment.sampleId)),
  'Mutation and copy-number records must belong to a profile sample');
  assertInput(validateContract('MutationProfile',canonical).valid,'Invalid canonical mutation profile');
  assertInput(canonical.mutations.length<=100000&&canonical.copyNumberSegments.length<=100000,'Persistence record limit exceeded');
  const quality={...result.quality};delete quality.diagnostics;
  const metadata={schemaVersion:canonical.schemaVersion,sampleMetadata:canonical.sampleMetadata,sourceFiles:canonical.sourceFiles,dataQuality:canonical.dataQuality,validationWarnings:canonical.validationWarnings,quality,readiness:result.readiness??{}};
  assertInput(bytes(metadata)<1048576,'Profile metadata exceeds supported document size');
  for(const item of [...canonical.mutations,...canonical.copyNumberSegments])assertInput(bytes(item)<1048576,'Canonical record exceeds supported document size');
  assertInput(canonical.sourceFiles.length>=1&&canonical.sourceFiles.length<=2&&['VCF','MAF'].includes(canonical.sourceFiles[0].format)&&(!canonical.sourceFiles[1]||['CSV','TSV'].includes(canonical.sourceFiles[1].format)),'Expected mutation source and optional supplementary copy-number source');
  const source=canonical.sourceFiles[0];assertInput(source?.sha256,'Mutation source hash is required');
  const copyHash=canonical.sourceFiles[1]?.sha256??null;
  const configurationFingerprint=hash({sampleMetadata:canonical.sampleMetadata,genomeBuild:canonical.sampleMetadata[0].genomeBuild,ingestionVersion:VERSION});
  const fingerprint=hash({caseId,mutationHash:source.sha256,copyHash,configurationFingerprint});
  const token=await acquire(caseId);
  let stored, uncertain=false, publishing=false;
  try{
   const existing=await MutationProfile.findOne({fingerprint}).lean();
   if(existing?.status==='READY')return {profile:profileSummary(existing),duplicate:true};
   if(existing){assertInput(existing.status==='FAILED'&&existing.cleanupComplete,'Previous import requires recovery before retry',409,'SERVICE_UNAVAILABLE');await MutationProfile.deleteOne({profileId:existing.profileId,status:'FAILED',cleanupComplete:true});}
   const profileId=`profile:${randomUUID()}`, chunks=artifacts(profileId,result);
   const canonicalBytes=bytes(canonical);
   stored={profileId};
   stored=await MutationProfile.create({...metadata,profileId,caseId,fingerprint,mutationFileSha256:source.sha256,copyNumberFileSha256:copyHash,configurationFingerprint,ingestionVersion:VERSION,genomeBuild:canonical.sampleMetadata[0].genomeBuild,mutationCount:canonical.mutations.length,segmentCount:canonical.copyNumberSegments.length,artifactCount:chunks.length,canonicalBytes,status:'WRITING',writerToken:token});
   const mutationInsertStart=performance.now();
   await batches(Mutation,canonical.mutations,(payload,ordinal)=>({profileId,caseId,mutationId:payload.mutationId,ordinal,chromosome:payload.chromosome,position:payload.position,gene:payload.gene,variantType:payload.variantType,vaf:payload.vaf,totalCopyNumber:payload.totalCopyNumber,payload}));
   const mutationInsertionMs=performance.now()-mutationInsertStart;
   await batches(CopyNumberSegment,canonical.copyNumberSegments,(payload,ordinal)=>({profileId,ordinal,sampleId:payload.sampleId,chromosome:payload.chromosome,startPosition:payload.startPosition,endPosition:payload.endPosition,payload}));
   await batches(ProfileArtifact,chunks,x=>x);
   const counts=await Promise.all([Mutation.countDocuments({profileId}),CopyNumberSegment.countDocuments({profileId}),ProfileArtifact.countDocuments({profileId})]);
   assertInput(counts[0]===stored.mutationCount&&counts[1]===stored.segmentCount&&counts[2]===stored.artifactCount,'Stored counts do not match expected profile',500,'INTERNAL_ERROR');
   publishing=true;
   const published=await MutationProfile.findOneAndUpdate({profileId,status:'WRITING',writerToken:token},{$set:{status:'READY'}},{returnDocument:'after'}).lean();
   assertInput(published,'Profile could not be published',500,'INTERNAL_ERROR');
   return {profile:profileSummary(published),duplicate:false,metrics:{mutationInsertionMs}};
  }catch(error){
   if(publishing||/Network|Selection|WriteConcern|PoolCleared/.test(error.name)){uncertain=true;throw new PersistenceError('Import outcome requires quiescent recovery before retry',503,'DATABASE_UNAVAILABLE');}
   if(stored){
    // A READY update may have succeeded despite a lost acknowledgement. Never delete it blindly.
    const current=await MutationProfile.findOne({profileId:stored.profileId}).lean();
    if(current?.status==='READY')return {profile:profileSummary(current),duplicate:false};
    await MutationProfile.updateOne({profileId:stored.profileId,writerToken:token,status:'WRITING'},{$set:{status:'FAILED',failureCode:'WRITE_FAILED'}});
    await cleanup(stored.profileId);
    await MutationProfile.updateOne({profileId:stored.profileId,status:'FAILED'},{$set:{cleanupComplete:true}});
   }
   if(error instanceof PersistenceError)throw error;
   throw new PersistenceError('Profile persistence failed; retry after recovery if necessary',503,'DATABASE_UNAVAILABLE');
  }finally{if(!uncertain)await release(caseId,token);}
 }
 return {
  ready,persistMutationProfile,
  async importProfile(caseId,input,options={}){const c=await cases.getRecord(caseId);assertInput(c.status==='ACTIVE','Archived cases cannot accept imports',409,'SERVICE_UNAVAILABLE');assertInput(!options.caseId||options.caseId===caseId,'Upload case ID conflicts with route');assertInput(!options.metadata?.caseId||options.metadata.caseId===caseId,'Sample case ID conflicts with route');const result=await normalizeMutationFile(input,{...options,caseId});return persistMutationProfile(caseId,result);},
  async getProfile(id){const p=await ready(id);return {...profileSummary(p),sampleMetadata:p.sampleMetadata,sourceFiles:p.sourceFiles,validationWarnings:p.validationWarnings};},
  async listProfiles(caseId,input={}){await cases.getRecord(caseId);const q=paginationSchema.parse(input),filter={caseId,status:'READY'};const [items,total]=await Promise.all([MutationProfile.find(filter).sort({createdAt:-1,profileId:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),MutationProfile.countDocuments(filter)]);return pageResult(items.map(profileSummary),total,q);},
  async listMutations(id,input={}){await ready(id);const q=mutationQuerySchema.parse(input),filter={profileId:id};for(const key of ['gene','chromosome','variantType'])if(q[key]!==undefined)filter[key]=q[key];if(q.minVaf!==undefined||q.maxVaf!==undefined)filter.vaf={...(q.minVaf!==undefined?{$gte:q.minVaf}:{}),...(q.maxVaf!==undefined?{$lte:q.maxVaf}:{})};if(q.hasVaf!==undefined)filter.vaf=q.hasVaf==='true'?{...filter.vaf,$ne:null}:null;if(q.hasCopyNumber!==undefined)filter.totalCopyNumber=q.hasCopyNumber==='true'?{$ne:null}:null;if(q.start!==undefined||q.end!==undefined)filter.position={...(q.start!==undefined?{$gte:q.start}:{}),...(q.end!==undefined?{$lte:q.end}:{})};const [rows,total]=await Promise.all([Mutation.find(filter).select({payload:1,_id:0}).sort({ordinal:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),Mutation.countDocuments(filter)]);return pageResult(rows.map(r=>r.payload),total,q);},
  async listSegments(id,input={}){await ready(id);const q=paginationSchema.parse(input),filter={profileId:id};const [rows,total]=await Promise.all([CopyNumberSegment.find(filter).sort({ordinal:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),CopyNumberSegment.countDocuments(filter)]);return pageResult(rows.map(r=>r.payload),total,q);},
  async getQuality(id){const p=await ready(id);const chunks=await ProfileArtifact.find({profileId:id,kind:'diagnostics'}).sort({ordinal:1}).lean();return {...p.quality,diagnostics:chunks.flatMap(c=>c.payload),dataQuality:p.dataQuality,validationWarnings:p.validationWarnings};},
  async getReadiness(id){return (await ready(id)).readiness;},
  async listProvenance(id,input={}){await ready(id);const q=paginationSchema.parse(input),filter={profileId:id,kind:'provenance'};const [chunks,total]=await Promise.all([ProfileArtifact.find(filter).sort({ordinal:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),ProfileArtifact.countDocuments(filter)]);return pageResult(chunks.map(c=>({chunk:c.ordinal,records:c.payload})),total,q);},
  async getCanonicalMutationProfile(id,options={}){const p=await ready(id);const maxRecords=Math.min(options.maxRecords??limits.reconstructRecords,limits.reconstructRecords),maxBytes=Math.min(options.maxBytes??limits.reconstructBytes,limits.reconstructBytes);assertInput(p.mutationCount+p.segmentCount<=maxRecords&&p.canonicalBytes<=maxBytes,'Canonical reconstruction exceeds explicit resource limits',413,'UNSUPPORTED_INPUT');const [mutations,segments]=await Promise.all([Mutation.find({profileId:id}).select({payload:1,_id:0}).sort({ordinal:1}).lean(),CopyNumberSegment.find({profileId:id}).select({payload:1,_id:0}).sort({ordinal:1}).lean()]);const canonical={schemaVersion:p.schemaVersion,profileId:p.profileId,caseId:p.caseId,sampleMetadata:p.sampleMetadata,mutations:mutations.map(m=>m.payload),copyNumberSegments:segments.map(s=>s.payload),sourceFiles:p.sourceFiles,dataQuality:p.dataQuality,validationWarnings:p.validationWarnings};assertInput(mutations.length===p.mutationCount&&segments.length===p.segmentCount&&bytes(canonical)<=maxBytes&&validateContract('MutationProfile',canonical).valid,'Persisted profile failed reconstruction validation',500,'INTERNAL_ERROR');return canonical;},
  async recoverStaleImports({before,confirmQuiescent=false}={}){assertInput(confirmQuiescent===true&&before instanceof Date&&Number.isFinite(before.valueOf())&&before.valueOf()<Date.now()-60000,'Recovery requires quiescent writers and a cutoff at least one minute old');const leases=await Case.find({'importLease.acquiredAt':{$lt:before}}).lean();let recovered=0;for(const c of leases){const token=c.importLease.token;const profiles=await MutationProfile.find({caseId:c.caseId,writerToken:token,status:{$in:['WRITING','FAILED']}}).lean();for(const p of profiles){await MutationProfile.updateOne({profileId:p.profileId,status:{$ne:'READY'}},{$set:{status:'FAILED',failureCode:'STALE_IMPORT'}});await cleanup(p.profileId);await MutationProfile.updateOne({profileId:p.profileId,status:'FAILED'},{$set:{cleanupComplete:true}});}await release(c.caseId,token);recovered++;}const failed=await MutationProfile.find({status:{$in:['WRITING','FAILED']},cleanupComplete:false,updatedAt:{$lt:before}}).lean();for(const p of failed){await MutationProfile.updateOne({profileId:p.profileId,status:{$ne:'READY'}},{$set:{status:'FAILED',failureCode:'STALE_IMPORT'}});await cleanup(p.profileId);await MutationProfile.updateOne({profileId:p.profileId,status:'FAILED'},{$set:{cleanupComplete:true}});}return {recoveredCases:recovered,cleanedFailedProfiles:failed.length};},
 };
}
