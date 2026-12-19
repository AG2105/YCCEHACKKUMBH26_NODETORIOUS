import { mlUrl, mlHeaders } from '../../clients/ml.transport.js';
import { z } from 'zod';
import { requestJson } from '../../clients/http.js';
import { literatureRoutes } from '../literature/literature.routes.js';
import { reportRoutes } from '../reports/report.routes.js';
import {Router} from 'express';
import {clinicalReportStore} from '../evidence/evidence.reports.js';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import {persistenceModels} from '../../models/persistence.js';
import {analysisService,digest,publicRun} from './analysis.service.js';
import {sendSuccess} from '../../utils/responses.js';
import {assertInput} from '../profiles/persistence.errors.js';
import {terminal} from './config.js';
export function analysisRoutes(options={}){
 const router=Router(),service=options.service??analysisService(options.persistence??persistenceModels(),options);
 const endpoint=(fn,status=200)=>async(req,res)=>sendSuccess(req,res,await fn(req),status);
 router.get('/analyses/:analysisId/clinical-evidence',endpoint(async req=>{const run=await service.get(req.params.analysisId);const slot=run.slots.find(s=>s.moduleId==='clinicalEvidence');assertInput(slot&&['COMPLETED','FAILED'].includes(slot.status),'Clinical report is still pending',409,'SERVICE_UNAVAILABLE');const sourceId=slot.reusedFrom&&slot.artifactId?(await service.readArtifact(slot.artifactId)).analysisId:req.params.analysisId;return clinicalReportStore(service.models.AnalysisRun.db).read(sourceId);}));
 router.get('/capabilities',endpoint(()=>({schemaVersion:'capabilities-1',researchOnly:true,modules:service.registry.list(),unavailable:{clinicalTrials:'No integrated trial discovery service'},availableWithPrerequisites:{literature:'PubMed on-demand literature search with publication metadata and available abstracts; not curated treatment evidence',prediction:'Conditional METABRIC_173 research classifier in tumorResearch',indelSignatures:'Pinned GRCh37 WGS ID83 fitting in tumorResearch',cohortComparison:'Descriptive comparison of observed gene symbols against imported cBioPortal cohorts; no cancer diagnosis or clinical prediction',similarTumours:'Gene-overlap reference lookup against imported cohorts; not clinically validated'},signatureGate:'SIGNATURE_ML_ENABLED requires verified matching FASTA/index and COSMIC matrix; service readiness is checked at execution'})));
 router.get('/analysis/modules',endpoint(()=>service.registry.list()));
 const signatureBenchmarkSchema=z.object({seed:z.coerce.number().int().min(0).max(2147483647).default(42),genomeBuild:z.enum(['GRCh38','GRCh37']).default('GRCh38')}).strict();
 router.post('/signatures/benchmark',endpoint(async req=>{const parsed=signatureBenchmarkSchema.safeParse(req.body??{});assertInput(parsed.success,'Invalid signature benchmark request payload',400,'VALIDATION_ERROR');const baseUrl=process.env.SIGNATURE_ML_SERVICE_URL??'http://localhost:8001';return requestJson(mlUrl(baseUrl,'/api/v1/signatures/benchmark'),{provider:'ML',method:'POST',timeoutMs:60000,maxBytes:4194304,headers:{...mlHeaders(),'Content-Type':'application/json','X-Request-ID':req.id},body:JSON.stringify(parsed.data)});}));
 router.get('/analysis/history',endpoint(async req=>{
  const rawLimit=Number(req.query.limit??20),limit=Number.isFinite(rawLimit)?Math.min(Math.max(Math.trunc(rawLimit),1),100):20;
  const cases=await service.persistence.Case.find({ownerId:req.user.userId}).select({caseId:1,externalCaseId:1,cancerType:1,_id:0}).lean();
  const caseMap=new Map(cases.map(c=>[c.caseId,c]));
  const caseIds=[...caseMap.keys()];
  if(caseIds.length===0)return {runs:[],total:0};
  const rows=await service.models.AnalysisRun.find({caseId:{$in:caseIds}}).sort({createdAt:-1}).limit(limit).select({_id:0,__v:0}).lean();
  return {total:rows.length,runs:rows.map(r=>({...publicRun(r),externalCaseId:caseMap.get(r.caseId)?.externalCaseId??null,cancerType:caseMap.get(r.caseId)?.cancerType??null}))};
 }));
 router.get('/analysis/worker-health',endpoint(async(req)=>{const ownedCases=await (options.persistence??persistenceModels()).Case.find({ownerId:req.user.userId}).select({caseId:1}).lean();const filter={caseId:{$in:ownedCases.map(c=>c.caseId)}};const [active,queued]=await Promise.all([service.models.AnalysisRun.find({...filter,status:'RUNNING'}).select({analysisId:1,lease:1,requiresRecovery:1,_id:0}).limit(100).lean(),service.models.AnalysisRun.countDocuments({...filter,status:'QUEUED'})]);return {queueCollection:service.models.AnalysisRun.collection.name,queued,running:active.map(r=>({analysisId:r.analysisId,workerId:r.lease?.workerId,heartbeatAt:r.lease?.heartbeatAt,expiresAt:r.lease?.expiresAt,requiresRecovery:r.requiresRecovery})),scope:'Active leases only; idle worker liveness is unknown'};}));
 router.post('/profiles/:profileId/analyses',endpoint(req=>service.create(req.params.profileId,req.body,req.headers['idempotency-key']),202));
 router.get('/profiles/:profileId/analyses',endpoint(req=>service.list(req.params.profileId,req.query)));
 for(const suffix of ['', '/status'])router.get(`/analyses/:analysisId${suffix}`,endpoint(async req=>publicRun(await service.get(req.params.analysisId))));
 router.get('/analyses/:analysisId/modules',endpoint(async req=>(await service.get(req.params.analysisId)).slots));
 router.get('/analyses/:analysisId/modules/:moduleId',endpoint(async req=>{const r=await service.get(req.params.analysisId);const slot=r.slots.find(s=>s.moduleId===req.params.moduleId);assertInput(slot,'Module not requested',404,'NOT_FOUND');const attempts=await service.models.AnalysisModuleRun.find({analysisId:r.analysisId,moduleId:slot.moduleId}).sort({attempt:1}).select({_id:0,__v:0}).limit(5).lean();return {...slot,attempts};}));
 router.get('/analyses/:analysisId/results',endpoint(req=>service.results(req.params.analysisId,null,req.query)));
 router.get('/analyses/:analysisId/results/:moduleId',endpoint(req=>service.results(req.params.analysisId,req.params.moduleId,req.query)));
 router.post('/analyses/:analysisId/results/clonalEvolution/joint-report',endpoint(async req=>{
  const run=await service.get(req.params.analysisId);
  const canonical=await service.results(run.analysisId,'clonalEvolution');
  const entry=service.registry.get('clonalEvolution');
  assertInput(entry.jointReport&&canonical.result.moduleVersion===entry.moduleVersion,'Joint diagnostics unavailable for this result version',404,'NOT_FOUND');
  const profile=await service.profiles.getCanonicalMutationProfile(run.profileId,{maxRecords:service.settings.ANALYSIS_PROFILE_MAX_RECORDS,maxBytes:service.settings.ANALYSIS_PROFILE_MAX_BYTES});
  const report=await entry.jointReport({analysisId:canonical.result.analysisId,configuration:canonical.clonalInputs,profile});
  assertInput(report,'Joint diagnostics require a joint clonality run',404,'NOT_FOUND');
  assertInput(digest([report.result.clones,report.result.alternativeTrees])===digest([canonical.result.data.clones,canonical.result.data.alternativeTrees]),'Joint diagnostics differ from the stored result',409,'VALIDATION_ERROR');
  delete report.result;
  return report;
 }));
 router.post('/analyses/:analysisId/cancel',endpoint(req=>service.cancel(req.params.analysisId),202));
 router.post('/analyses/:analysisId/retry',endpoint(req=>service.retry(req.params.analysisId,req.headers['idempotency-key']),202));
 router.post('/analyses/:analysisId/counterfactual',endpoint(async req=>{
  await service.get(req.params.analysisId);
  return {schemaVersion:'2.0.0',status:'unsupported',reasons:['counterfactual_unsupported_for_research_ensemble']};
 }));
 router.get('/analyses/:analysisId/events',async(req,res,next)=>{
  let closed=false;const controller=new globalThis.AbortController();
  const close=()=>{closed=true;controller.abort();};
  try{
   const initial=await service.get(req.params.analysisId),value=req.headers['last-event-id']??'0';assertInput(typeof value==='string'&&/^\d{1,15}$/.test(value),'Invalid Last-Event-ID',400);let after=Number(value);assertInput(after<=initial.sequence,'Last-Event-ID is ahead of analysis',400);
   res.status(200).set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();res.on('close',close);
   async function write(text){if(closed)return;if(!res.write(text)){try{await once(res,'drain',{signal:controller.signal});}catch{close();}}}
   await write(`event: snapshot\ndata: ${JSON.stringify({status:initial.status,progress:initial.progress,successfulCoverage:initial.successfulCoverage,sequence:initial.sequence})}\n\n`);
   const streamStarted=Date.now();
   let lastHeartbeat=Date.now(),replayed=0;
   while(!closed){if(process.env.VERCEL==='1'&&Date.now()-streamStarted>25000)break;const polled=await service.pollEvents(initial.analysisId,after);for(const event of polled.events){if(closed)break;await write(`id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`);after=event.sequence;replayed++;}if(replayed>5000){await write('event: resync_required\ndata: {"reason":"Replay limit; fetch status and reconnect using snapshot sequence"}\n\n');break;}if(terminal(polled.status)&&after>=polled.sequence)break;if(Date.now()-lastHeartbeat>=service.settings.ANALYSIS_SSE_HEARTBEAT_MS){await write(': heartbeat\n\n');lastHeartbeat=Date.now();}try{await delay(service.settings.ANALYSIS_SSE_POLL_INTERVAL_MS,undefined,{signal:controller.signal});}catch{break;}}
   if(!closed)res.end();
  }catch(error){if(!res.headersSent)next(error);else if(!closed)res.end();}
  finally{res.off('close',close);controller.abort();}
 });
 router.use(literatureRoutes(service, options));
 router.use(reportRoutes(service));
 return router;
}
