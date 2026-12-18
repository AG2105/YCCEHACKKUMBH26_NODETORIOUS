import {Router} from 'express';
import {z} from 'zod';
import {persistenceModels} from '../../models/persistence.js';
import {caseService} from '../cases/cases.service.js';
import {profileService} from './profiles.service.js';
import {caseIdSchema} from '../cases/cases.validation.js';
import {uploadMiddleware} from '../ingestion/upload/upload.middleware.js';
import {assertInput,PersistenceError} from './persistence.errors.js';
import {sendSuccess} from '../../utils/responses.js';
import {liveModuleReadiness} from '../analysis/readiness.js';
const uploadOptions=z.object({selectedSample:z.string().min(1).optional(),genomeBuild:z.string().min(1).optional(),caseId:z.string().optional(),metadata:z.record(z.string(),z.unknown()).optional()}).strict();
export function persistenceRoutes(config={}){
 const router=Router(),models=config.models??persistenceModels(),cases=caseService(models),profiles=profileService(models,config.limits);
 const endpoint=(fn,status=200)=>async(req,res)=>sendSuccess(req,res,await fn(req),status);
 router.post('/cases',endpoint(req=>caseService(models,req.user.userId).createCase(req.body),201));
 router.get('/cases',endpoint(req=>caseService(models,req.user.userId).listCases(req.query)));
 router.get('/cases/:caseId',endpoint(req=>cases.getCase(req.params.caseId)));
 router.patch('/cases/:caseId',endpoint(req=>cases.updateCase(req.params.caseId,req.body)));
 router.delete('/cases/:caseId',endpoint(req=>cases.archiveCase(req.params.caseId)));
 router.get('/cases/:caseId/profiles',endpoint(req=>profiles.listProfiles(req.params.caseId,req.query)));
 router.post('/cases/:caseId/profiles',async(req,_res,next)=>{caseIdSchema.parse(req.params.caseId);const c=await cases.getRecord(req.params.caseId);assertInput(c.status==='ACTIVE','Archived cases cannot accept imports',409,'SERVICE_UNAVAILABLE');next();},uploadMiddleware(config.upload),async(req,res,next)=>{
  try{assertInput(req.files?.file?.[0],'Multipart field "file" is required');let options;try{options=uploadOptions.parse(req.body.options?JSON.parse(req.body.options):{});}catch{throw new PersistenceError('Invalid upload options',400);}
   const f=req.files.file[0],cn=req.files.copyNumber?.[0];const result=await profiles.importProfile(req.params.caseId,{path:f.path,name:f.originalname},{...options,copyNumberInput:cn?{path:cn.path,name:cn.originalname}:undefined});await req.cleanupUpload();sendSuccess(req,res,result,result.duplicate?200:201);
  }catch(error){await req.cleanupUpload?.();next(error);}
 });
 router.get('/profiles/:profileId',endpoint(req=>profiles.getProfile(req.params.profileId)));
 router.get('/profiles/:profileId/mutations',endpoint(req=>profiles.listMutations(req.params.profileId,req.query)));
 router.get('/profiles/:profileId/copy-number-segments',endpoint(req=>profiles.listSegments(req.params.profileId,req.query)));
 router.get('/profiles/:profileId/quality',endpoint(req=>profiles.getQuality(req.params.profileId)));
 router.get('/profiles/:profileId/readiness',endpoint(async req=>config.readinessRegistry
  ? liveModuleReadiness(config.readinessRegistry,await profiles.getCanonicalMutationProfile(req.params.profileId))
  : profiles.getReadiness(req.params.profileId)));
 router.post('/profiles/:profileId/readiness',endpoint(async req=>{
  const {parameters}=z.object({parameters:z.record(z.string(),z.unknown()).default({})}).strict().parse(req.body);
  assertInput(config.readinessRegistry,'Live module readiness unavailable',503,'SERVICE_UNAVAILABLE');
  for(const [id,value] of Object.entries(parameters)) {const entry=config.readinessRegistry.get(id);assertInput(entry,'Unknown module');entry.parameters.parse(value);}
  return liveModuleReadiness(config.readinessRegistry,await profiles.getCanonicalMutationProfile(req.params.profileId),parameters);
 }));
 router.get('/profiles/:profileId/provenance',endpoint(req=>profiles.listProvenance(req.params.profileId,req.query)));
 return router;
}
