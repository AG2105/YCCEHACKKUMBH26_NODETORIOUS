// EXPLICIT SYNTHETIC INFRASTRUCTURE HARNESS, NOT ONCOLOGY INFERENCE.
import {performance} from 'node:perf_hooks';
import {resourceUsage} from 'node:process';
import {once} from 'node:events';
import {TextDecoder} from 'node:util';
import request from 'supertest';
import {isolatedMongo} from '../tests/helpers/isolatedMongo.js';
import {analysisHarness,syntheticRegistry,envelope} from '../tests/helpers/analysisHarness.js';
import {AnalysisWorker} from '../src/modules/analysis/worker.js';
import {createApp} from '../src/app.js';
const db=await isolatedMongo();
try{
 for(const count of [1000,10000,100000]){
  const progressTimes=[],artifactTimes=[];let active=0,peakModules=0;
  const registry=syntheticRegistry(['annotations','signatures']);
  for(const id of ['annotations','signatures'])registry.entries.get(id).handler=async context=>{active++;peakModules=Math.max(peakModules,active);const start=performance.now();await context.reportProgress({percentage:40});progressTimes.push(performance.now()-start);const result=await envelope(id,context);active--;return result;};
  const h=await analysisHarness(db,{registry,count,config:{ANALYSIS_PROFILE_MAX_RECORDS:100000,ANALYSIS_PROFILE_MAX_BYTES:134217728}}),s=h.service;
  const original=s.storeArtifact;s.storeArtifact=async(...args)=>{const start=performance.now();const result=await original(...args);artifactTimes.push(performance.now()-start);return result;};
  const app=createApp({persistence:{models:db.models},analysis:{service:s}}),server=app.listen(0,'127.0.0.1');await once(server,'listening');
  try{
   const createStart=performance.now();const created=await request(app).post(`/api/v1/profiles/${h.profileId}/analyses`).send({modules:['annotations','signatures']});if(created.status!==202)throw new Error('Synthetic creation failed');const creationMs=performance.now()-createStart,id=created.body.data.analysisId;
   const stream=await globalThis.fetch(`http://127.0.0.1:${server.address().port}/api/v1/analyses/${id}/events`),reader=stream.body.getReader();
   const delivery=(async()=>{let text='',observedAt=null;while(true){const {value,done}=await reader.read();if(done)break;text+=new TextDecoder().decode(value);if(observedAt===null&&/event: analysis.started/.test(text))observedAt=Date.now();}const sequence=Number(text.match(/id: (\d+)\nevent: analysis.started/)?.[1]);if(!sequence)throw new Error('Missing cross-store SSE event');const event=await s.models.AnalysisEvent.findOne({analysisId:id,sequence}).lean();return observedAt-new Date(event.timestamp).valueOf();})();
   const a=new AnalysisWorker(s),b=new AnalysisWorker(s),claimStart=performance.now();const claimed=await Promise.all([a.claim(),b.claim()]);const claimMs=performance.now()-claimStart;if(claimed.filter(Boolean).length!==1)throw new Error('Claim contention failed');
   const executeStart=performance.now();await a.execute(claimed.find(Boolean));const schedulingAndExecutionMs=performance.now()-executeStart;const sseDeliveryLatencyMs=await delivery;
   const run=await s.get(id);if(run.status!=='COMPLETED')throw new Error('Synthetic analysis not completed');
   const artifactStart=performance.now();await s.results(id,'signatures');const artifactRetrievalMs=performance.now()-artifactStart;
   const queued=await s.create(h.profileId,{modules:['annotations'],independentRerun:true}),cancelStart=performance.now();await s.cancel(queued.analysisId);const cancellationMs=performance.now()-cancelStart;
   console.log(JSON.stringify({syntheticOnly:true,persistedMutations:count,creationMs:Math.round(creationMs),competingClaimMs:Math.round(claimMs),schedulingAndSyntheticExecutionMs:Math.round(schedulingAndExecutionMs),meanProgressPersistenceMs:Math.round(progressTimes.reduce((a,b)=>a+b,0)/progressTimes.length),meanArtifactStorageMs:Math.round(artifactTimes.reduce((a,b)=>a+b,0)/artifactTimes.length),artifactRetrievalMs:Math.round(artifactRetrievalMs),cancellationMs:Math.round(cancellationMs),sseDeliveryLatencyMs,peakConcurrentModules:peakModules,peakRssMiB:Math.round(resourceUsage().maxRSS/1024),events:await s.models.AnalysisEvent.countDocuments({analysisId:id})}));
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await db.close();}
