import { projectArtifact } from '../reports/report.service.js';
import {randomUUID} from 'node:crypto';
import {setInterval,clearInterval} from 'node:timers';
import {setTimeout as delay} from 'node:timers/promises';
import {terminal,moduleTerminal} from './config.js';
import {deriveStatus,progressOf,ExecutionFailure} from './state.js';
import {defaultReadiness} from './registry.js';
import {assertInput} from '../profiles/persistence.errors.js';
import {logger} from '../../config/logger.js';
export class AnalysisWorker{
 constructor(service,{workerId=`worker:${randomUUID()}`}={}){this.service=service;this.workerId=workerId;this.active=new Map();this.stopping=false;}
 async claim(analysisId=null){if(this.stopping)return null;const s=this.service,token=randomUUID(),run=await s.models.AnalysisRun.findOneAndUpdate({status:'QUEUED',...(analysisId?{analysisId}:{})},{$set:{status:'RUNNING',startedAt:new Date(),lease:{workerId:this.workerId,token,expiresAt:new Date(Date.now()+s.settings.ANALYSIS_WORKER_LEASE_MS),heartbeatAt:new Date()}}},{sort:{createdAt:1},returnDocument:'after'}).lean();if(run)logger.info({analysisId:run.analysisId,workerId:this.workerId,modules:run.slots.map(({moduleId,moduleVersion})=>({moduleId,moduleVersion}))},'Analysis run claimed');return run;}
 async heartbeat(id,token){const s=this.service;const result=await s.models.AnalysisRun.updateOne({analysisId:id,status:'RUNNING',cancellationRequestedAt:null,'lease.token':token,'lease.expiresAt':{$gt:new Date()}},{$set:{'lease.expiresAt':new Date(Date.now()+s.settings.ANALYSIS_WORKER_LEASE_MS),'lease.heartbeatAt':new Date()}});return result.matchedCount===1;}
 async patchSlot(id,token,moduleId,edit,type,allowCancel=false){return this.service.change(id,r=>{const slots=r.slots.map(s=>{if(s.moduleId!==moduleId)return s;const next=edit(s);next.message={PENDING:'Pending execution',RUNNING:'Executing module',COMPLETED:'Validated result published',FAILED:'Module failed; inspect sanitized errors',SKIPPED:'Module skipped; inspect skip reason',CANCELLED:'Cancellation finalized'}[next.status];const transitions={PENDING:['RUNNING','SKIPPED','CANCELLED'],RUNNING:['RUNNING','COMPLETED','FAILED','CANCELLED'],FAILED:['RUNNING']};assertInput(transitions[s.status]?.includes(next.status)&&!(s.status==='FAILED'&&next.attempt!==s.attempt+1),'Invalid module state transition',409,'VALIDATION_ERROR');return next;});return {slots,...progressOf(slots)};},{token,moduleId,type,allowCancel});}
 async execute(run,{maxGroups=Infinity}={}){const s=this.service,id=run.analysisId,token=run.lease.token,controllers=new Set();let stopped=false,heartbeatBusy=false;
 const heartbeat=setInterval(async()=>{if(heartbeatBusy)return;heartbeatBusy=true;try{if(!await this.heartbeat(id,token)){stopped=true;for(const c of controllers)c.abort();}}catch{stopped=true;for(const c of controllers)c.abort();}finally{heartbeatBusy=false;}},s.settings.ANALYSIS_WORKER_HEARTBEAT_MS);heartbeat.unref();
 try{
  await s.change(id,()=>({}),{token,type:'analysis.started'});
  const needsProfile=run.slots.some(slot=>slot.status==='PENDING'&&s.registry.get(slot.moduleId)?.handler);
  const header=await s.profiles.ready(run.profileId);
  if(needsProfile&&(header.mutationCount+header.segmentCount>s.settings.ANALYSIS_PROFILE_MAX_RECORDS||header.canonicalBytes>s.settings.ANALYSIS_PROFILE_MAX_BYTES)){
   for(const slot of run.slots.filter(m=>m.status==='PENDING'))await this.patchSlot(id,token,slot.moduleId,m=>({...m,status:'SKIPPED',stage:'skipped',skipReason:'UNSUPPORTED_CONFIGURATION',completedAt:new Date()}),'module.skipped');
   const current=await s.get(id);await s.change(id,r=>({status:deriveStatus(r.slots),completedAt:new Date(),lease:null,...progressOf(r.slots)}),{token,type:`analysis.${deriveStatus(current.slots).toLowerCase()}`});return;
  }
  const profile=needsProfile?await s.profiles.getCanonicalMutationProfile(run.profileId,{maxRecords:s.settings.ANALYSIS_PROFILE_MAX_RECORDS,maxBytes:s.settings.ANALYSIS_PROFILE_MAX_BYTES}):null;
  const readiness=header.readiness??{};
  // One immutable canonical object is shared by handlers, not reconstructed per module.
  function freeze(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.freeze(v);for(const child of Object.values(v))freeze(child);}return v;}freeze(profile);
  let groups=0;
  while(true){const current=await s.get(id);if(current.cancellationRequestedAt||stopped){await this.finalizeCancelled(id,token);return;}if(terminal(current.status))return;
   const pending=current.slots.filter(slot=>slot.status==='PENDING');if(!pending.length)break;
   if(groups>=maxGroups){await s.change(id,()=>({status:'QUEUED',lease:null}),{token,type:'analysis.queued'});return;}
   const ready=pending.filter(slot=>slot.dependencies.every(dep=>moduleTerminal(current.slots.find(x=>x.moduleId===dep)?.status))&&slot.optionalDependencies.filter(dep=>current.slots.some(x=>x.moduleId===dep)).every(dep=>moduleTerminal(current.slots.find(x=>x.moduleId===dep)?.status)));
   assertInput(ready.length,'Execution plan is blocked',500,'INTERNAL_ERROR');
   const group=ready.slice(0,s.settings.ANALYSIS_MODULE_CONCURRENCY);
   await Promise.all(group.map(slot=>this.executeSlot(current,slot,profile,readiness,controllers)));
   groups++;
  }
  const final=await s.get(id);await s.change(id,r=>({status:deriveStatus(r.slots),completedAt:new Date(),lease:null,errorSummaries:r.slots.flatMap(m=>m.errors??[]).slice(0,10),warnings:r.slots.flatMap(m=>m.warnings??[]).slice(0,10),...progressOf(r.slots)}),{token,type:`analysis.${deriveStatus(final.slots).toLowerCase()}`});
 }catch(error){for(const c of controllers)c.abort();const current=await s.get(id).catch(()=>null);if(current?.cancellationRequestedAt){await this.finalizeCancelled(id,token).catch(()=>{});}else if(current?.lease?.token===token&&!terminal(current.status)){try{await s.change(id,r=>{const slots=r.slots.map(m=>moduleTerminal(m.status)?m:{...m,status:'FAILED',retryEligible:false,errors:[{code:'MODULE_FAILED',message:'Execution interrupted; review worker state',details:[]}],completedAt:new Date()});return {slots,status:deriveStatus(slots),completedAt:new Date(),requiresRecovery:true,...progressOf(slots)};},{token,type:'analysis.failed'});}catch{/* Ownership/DB uncertainty: leave lease for fenced recovery. */}}logger.error({analysisId:id,code:error instanceof ExecutionFailure?error.code:'WORKER_INTERRUPTED'},'Analysis execution interrupted');
 }finally{clearInterval(heartbeat);}
 }
 async finalizeCancelled(id,token){return this.service.change(id,r=>{const slots=r.slots.map(s=>moduleTerminal(s.status)?s:{...s,status:'CANCELLED',skipReason:'USER_CANCELLATION',completedAt:new Date()});return {status:'CANCELLED',completedAt:new Date(),slots,lease:null,...progressOf(slots)};},{token,type:'analysis.cancelled',allowCancel:true});}
 async executeSlot(run,original,profile,readiness,controllers){const s=this.service,id=run.analysisId,token=run.lease.token,moduleId=original.moduleId,entry=s.registry.get(moduleId);
  const failedDependency=original.dependencies.some(dep=>run.slots.find(m=>m.moduleId===dep)?.status!=='COMPLETED');
  let reason=failedDependency?'DEPENDENCY_FAILURE':!entry?.handler?'MODULE_UNAVAILABLE':entry.moduleVersion!==original.moduleVersion?'UNSUPPORTED_CONFIGURATION':null;
  if(!reason){const checked=await(entry.readiness?entry.readiness({profile,readiness,configuration:run.configuration.parameters[moduleId]??{}}):defaultReadiness(moduleId,profile,readiness));if(!checked.ready)reason=checked.reason??'MISSING_INPUT_FIELDS';}
  if(reason){logger.warn({analysisId:id,moduleId,workerId:this.workerId,skipReason:reason,handlerAvailable:Boolean(entry?.handler),moduleVersion:entry?.moduleVersion??null,plannedModuleVersion:original.moduleVersion},'Analysis module skipped');await this.patchSlot(id,token,moduleId,slot=>({...slot,status:'SKIPPED',stage:'skipped',skipReason:['DEPENDENCY_FAILURE','MODULE_UNAVAILABLE','UNSUPPORTED_CONFIGURATION','MISSING_REFERENCE_RESOURCE','MISSING_INPUT_FIELDS','INSUFFICIENT_DATA_QUALITY','SERVICE_UNAVAILABLE'].includes(reason)?reason:'MISSING_INPUT_FIELDS',completedAt:new Date()}),'module.skipped');return;}
  const maxAttempts=entry.idempotent?Math.min(entry.maxAttempts,s.settings.ANALYSIS_MODULE_MAX_ATTEMPTS):1;
  for(let attempt=1;attempt<=maxAttempts;attempt++){
   const attemptId=`attempt:${randomUUID()}`,startedAt=new Date();let controller=new globalThis.AbortController(),timer,closed=false,lastProgress=-1,lastProgressTime=0,progressChain=Promise.resolve();controllers.add(controller);
   const slot={...original,attempt,attemptId,status:'RUNNING',startedAt,completedAt:null,stage:'executing',progress:null,errors:[],warnings:[],retryEligible:false};
   await this.patchSlot(id,token,moduleId,()=>slot,'module.started');
   await s.models.AnalysisModuleRun.create({analysisId:id,moduleId,attemptId,moduleVersion:entry.moduleVersion,dependencies:slot.dependencies,attempt,status:'RUNNING',startedAt,retryEligible:false});
   const reportProgress=({percentage=null,stage='executing'}={})=>{if(closed)return Promise.resolve();if(percentage!==null&&(!Number.isFinite(percentage)||percentage<lastProgress||percentage<0||percentage>99))return Promise.resolve();if(stage!=='executing'&&stage!=='validating'&&stage!=='waiting')stage='executing';if(Date.now()-lastProgressTime<250&&(percentage===null||percentage-lastProgress<5))return Promise.resolve();lastProgressTime=Date.now();if(percentage!==null)lastProgress=percentage;progressChain=progressChain.then(async()=>{if(closed)return;await this.patchSlot(id,token,moduleId,m=>m.attemptId===attemptId?{...m,progress:percentage??m.progress,stage}:m,'module.progress');});progressChain.catch(()=>{});return progressChain;};
   try{
    const dependencies={};const depIds=[...slot.dependencies,...slot.optionalDependencies];if(depIds.length){const current=await s.get(id);await Promise.all(depIds.map(async dep=>{const upstream=current.slots.find(m=>m.moduleId===dep);if(upstream?.artifactId)dependencies[dep]=projectArtifact(await s.readArtifact(upstream.artifactId),id);}));}
    const timeout=process.env.VERCEL==='1'?Math.min(entry.timeoutMs??Infinity,s.settings.ANALYSIS_MODULE_TIMEOUT_MS):(entry.timeoutMs??s.settings.ANALYSIS_MODULE_TIMEOUT_MS);
    const abortPromise=new Promise((_,reject)=>{controller.signal.addEventListener('abort',()=>reject(new ExecutionFailure('CANCELLED',false)),{once:true});});
    const timed=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(new ExecutionFailure('TIMEOUT',true));controller.abort();},timeout);});
    const result=await Promise.race([Promise.resolve().then(()=>entry.handler({analysisId:id,profileId:run.profileId,moduleId,attemptId,configuration:run.configuration.parameters[moduleId]??{},profile,dependencyArtifacts:dependencies,signal:controller.signal,reportProgress})),timed,abortPromise]);
    closed=true;clearTimeout(timer);await progressChain;
    const current=await s.get(id);assertInput(!current.cancellationRequestedAt&&current.lease?.token===token,'Execution cancelled or ownership lost',409,'CANCELLED');
    const artifactId=await s.storeArtifact(run,slot,result);
    await this.patchSlot(id,token,moduleId,m=>{assertInput(m.attemptId===attemptId,'Attempt ownership changed',409,'CANCELLED');return {...m,status:'COMPLETED',progress:100,stage:'completed',artifactId,completedAt:new Date(),durationMs:Date.now()-startedAt,warnings:result.warnings.slice(0,10).map(()=>({code:'MODULE_WARNING',message:'Module warning; inspect validated result'}))};},'module.completed');
    await s.models.AnalysisModuleRun.updateOne({attemptId},{$set:{status:'COMPLETED',progress:100,completedAt:new Date(),durationMs:Date.now()-startedAt,artifactId}});logger.info({analysisId:id,moduleId,durationMs:Date.now()-startedAt},'Module completed');return;
   }catch(error){closed=true;clearTimeout(timer);controller.abort();await progressChain.catch(()=>{});if(/Network|Selection|WriteConcern|PoolCleared/.test(error.name))throw error;const current=await s.get(id);if(current.slots.find(m=>m.moduleId===moduleId)?.status==='COMPLETED')return;if(current.cancellationRequestedAt){await s.models.AnalysisModuleRun.updateOne({attemptId,status:'RUNNING'},{$set:{status:'CANCELLED',completedAt:new Date(),durationMs:Date.now()-startedAt,retryEligible:false}});return;}if(current.lease?.token!==token||terminal(current.status))return;
    const retryEligible=error instanceof ExecutionFailure&&error.retryable&&entry.idempotent;const failure={code:error instanceof ExecutionFailure?error.code:'VALIDATION_ERROR',message:error instanceof ExecutionFailure?'Module execution failed':'Module output or execution failed validation',details:[]};
    await s.models.AnalysisModuleRun.updateOne({attemptId},{$set:{status:'FAILED',errorSummaries:[failure],completedAt:new Date(),durationMs:Date.now()-startedAt,retryEligible}});
    await this.patchSlot(id,token,moduleId,m=>({...m,status:'FAILED',stage:'failed',errors:[failure],completedAt:new Date(),durationMs:Date.now()-startedAt,retryEligible}),'module.failed');
    if(!retryEligible||attempt===maxAttempts)return;
    await s.change(id,()=>({}),{token,type:'module.retry_scheduled',moduleId});await delay(Math.min(5000,100*2**(attempt-1)));
    const latest=await s.get(id);if(latest.cancellationRequestedAt)return;
   }finally{closed=true;clearTimeout(timer);controllers.delete(controller);}
  }
 }
 async tick(){if(this.polling)return this.polling;this.polling=this.poll();try{return await this.polling;}finally{this.polling=null;}}
 async poll(){const s=this.service;await s.recoverExpired();while(!this.stopping&&this.active.size<s.settings.ANALYSIS_WORKER_CONCURRENCY){const run=await this.claim();if(!run)break;const task=this.execute(run).catch(()=>logger.error({analysisId:run.analysisId,code:'WORKER_LOST'},'Worker execution interrupted')).finally(()=>this.active.delete(run.analysisId));this.active.set(run.analysisId,task);}return this.active.size;}
 async drain(){await this.tick();await Promise.all([...this.active.values()]);}
 async start(){logger.info({workerId:this.workerId,concurrency:this.service.settings.ANALYSIS_WORKER_CONCURRENCY},'Analysis worker started');while(!this.stopping){try{await this.tick();}catch{logger.error({workerId:this.workerId,code:'QUEUE_POLL_FAILED'},'Worker poll failed');}await delay(this.service.settings.ANALYSIS_WORKER_POLL_INTERVAL_MS);}await Promise.allSettled([...this.active.values()]);}
 async stop(){this.stopping=true;await Promise.allSettled([...this.active.values()]);}
}
