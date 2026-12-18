import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from './helpers/authenticatedApp.js';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { createTestApp as createApp, TEST_OWNER } from './helpers/authenticatedApp.js';
import { analysisService } from '../src/modules/analysis/analysis.service.js';
import { analysisModels, initializeAnalyses } from '../src/models/analysis.js';
import { createProductionRegistry } from '../src/modules/analysis/productionRegistry.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
import { ExecutionFailure } from '../src/modules/analysis/state.js';
import { createClonalClient } from '../src/clients/clonal.client.js';

let db, python, url, service;
let rejectSimulation = false;
beforeAll(async()=>{
  db=await isolatedMongo();
  const executable=process.env.PARAM_TEST_PYTHON ?? fileURLToPath(
    new URL(process.platform==='win32'?'../../ml/.venv/Scripts/python.exe':'../../ml/.venv/bin/python',import.meta.url));
  // Port zero reserves a free port atomically inside the child process.
  python=spawn(executable,['-u','-c',
    'import socket,uvicorn; from app.clonal_main import app; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1],flush=True); uvicorn.Server(uvicorn.Config(app,log_level="error")).run(sockets=[s])',
  ],{cwd:fileURLToPath(new URL('../../ml/',import.meta.url)),stdio:['ignore','pipe','pipe']});
  const port=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('Python startup timeout')),90000);
    python.once('error',error=>{clearTimeout(timeout);reject(error);});
    python.once('exit',code=>{clearTimeout(timeout);reject(new Error('Python exited during startup: '+code));});
    python.stdout.once('data',chunk=>{clearTimeout(timeout);resolve(Number(String(chunk).trim()));});
  });
  url='http://127.0.0.1:'+port;
  for(let i=0;i<200;i++){
    try {if((await globalThis.fetch(url+'/health')).ok)break;}catch{/* Wait for ASGI startup. */}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  expect((await globalThis.fetch(url+'/health')).ok).toBe(true);
  const models=analysisModels(db.connection);await initializeAnalyses(models);
  const actualClient=createClonalClient({baseUrl:url,timeoutMs:60000});
  const registry=createProductionRegistry(db.models,{
    clonalClient:{health:actualClient.health,call:async(operation,payload,options)=>{
      if(operation==='simulation'&&rejectSimulation)throw new ExecutionFailure('SERVICE_UNAVAILABLE',true);
      return actualClient.call(operation,payload,options);
    }},
  });
  registry.get('simulation').maxAttempts=1;
  service=analysisService(db.models,{models,registry,ownerId:TEST_OWNER,config:{
    ANALYSIS_WORKER_LEASE_MS:120000,ANALYSIS_WORKER_HEARTBEAT_MS:1000,
  }});
},180000);
afterAll(async()=>{python?.kill();await db?.close();});

async function upload(purity=.8){
  const app=createApp({persistence:{models:db.models},analysis:{service}});
  const c=await request(app).post('/api/v1/cases').send({displayLabel:'SYNTHETIC Param integration'});
  expect(c.status).toBe(201);
  const header='Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tt_ref_count\tt_alt_count\tt_depth';
  const rows=Array.from({length:36},(_,i)=>['TP53','GRCh38','7',100+i,100+i,'C','T','SYNTHETIC',i<24?640:920,i<24?360:80,1000].join('\t'));
  const cn='sample_id,chromosome,start_position,end_position,total_copy_number,minor_copy_number,major_copy_number,genome_build\nSYNTHETIC,7,1,1000,2,1,1,GRCh38\n';
  const p=await request(app).post('/api/v1/cases/'+c.body.data.caseId+'/profiles')
    .field('options',JSON.stringify({metadata:{tumourPurity:purity,cancerType:'SYNTHETIC'}}))
    .attach('file',Buffer.from([header,...rows].join('\n')),'synthetic.maf')
    .attach('copyNumber',Buffer.from(cn),'synthetic.csv');
  expect(p.status,JSON.stringify(p.body)).toBe(201);
  return {app,profileId:p.body.data.profile.profileId};
}
describe('uploaded MAF ? MongoDB ? actual Python service ? validated worker artifacts',()=>{
  it('executes and persists all three Param modules with explicit hypothetical simulation',async()=>{
    const h=await upload();
    const run=await request(h.app).post('/api/v1/profiles/'+h.profileId+'/analyses').send({
      modules:['simulation'],
      parameters:{
        clonalEvolution:{mutationMultiplicity:1},
        resistanceForecast:{drugIds:['synthetic:agent']},
        simulation:{
          timeUnit:'days',timePoints:[0,1,2],
          hypotheticalTherapySchedule:[{drugId:'synthetic:agent',startTime:0,endTime:2,exposure:null,exposureUnit:null}],
          scenarioConfiguration:{parameterProvenance:'hypothetical',
            netGrowthRatesPerDay:{'clone-1':.1,'clone-2':.2},
            drugKillRatesPerDay:{'synthetic:agent':{'clone-1':.3,'clone-2':0}}},
        },
      },
    });
    expect(run.status,JSON.stringify(run.body)).toBe(202);
    await new AnalysisWorker(service).drain();
    const state=await service.get(run.body.data.analysisId);
    expect(state.status,JSON.stringify(state.slots)).toBe('COMPLETED');
    const clones=await service.results(state.analysisId,'clonalEvolution');
    expect(clones.result.data.clones).toHaveLength(2);
    expect(clones.result.data.clones[0].exclusivePopulationFraction).toBeCloseTo(.7);
    const resistance=await service.results(state.analysisId,'resistanceForecast');
    expect(resistance.result.data.relationships.every(row=>row.status==='UNKNOWN'&&row.score===null)).toBe(true);
    const simulation=await service.results(state.analysisId,'simulation');
    expect(simulation.result.data.researchOnly).toBe(true);
    expect(simulation.result.data.totalTumourBurden.at(-1))
      .toBeCloseTo(.7*Math.exp(-.4)+.2*Math.exp(.4));
    const replay=await request(h.app).post('/api/v1/analyses/'+state.analysisId+'/simulations')
      .send({configuration:{...state.configuration.parameters.simulation,
        hypotheticalTherapySchedule:[],scenarioConfiguration:{parameterProvenance:'hypothetical',
          netGrowthRatesPerDay:{'clone-1':0,'clone-2':0},drugKillRatesPerDay:{}}}});
    expect(replay.status,JSON.stringify(replay.body)).toBe(202);
    const invalidDrug=await request(h.app).post('/api/v1/analyses/'+state.analysisId+'/simulations')
      .send({configuration:{...state.configuration.parameters.simulation,hypotheticalTherapySchedule:[
        {drugId:'unlinked',startTime:0,endTime:1,exposure:null,exposureUnit:null}]}});
    expect(invalidDrug.status).toBe(400);
    await new AnalysisWorker(service).drain();
    const child=await service.results(replay.body.data.simulationId,'simulation');
    expect(child.result.data.totalTumourBurden.at(-1)).toBeCloseTo(.9);
    const stored=await service.profiles.getCanonicalMutationProfile(h.profileId);
    expect(stored.sampleMetadata[0].metadata.clonality).toBeUndefined();
  },120000);

  it('reruns identity-bound upstream results on retry instead of relabelling artifacts',async()=>{
    const h=await upload();
    const config={
      modules:['simulation'],parameters:{
        clonalEvolution:{mutationMultiplicity:1},
        resistanceForecast:{drugIds:['synthetic:agent']},
        simulation:{timeUnit:'days',timePoints:[0,1],
          hypotheticalTherapySchedule:[],
          scenarioConfiguration:{parameterProvenance:'hypothetical',
            netGrowthRatesPerDay:{'clone-1':0,'clone-2':0},drugKillRatesPerDay:{}}},
      },
    };
    rejectSimulation=true;
    const first=await service.create(h.profileId,config);
    await new AnalysisWorker(service).drain();
    expect((await service.get(first.analysisId)).status).toBe('PARTIALLY_COMPLETED');
    const original=await service.results(first.analysisId,'clonalEvolution');
    rejectSimulation=false;
    const retry=await service.retry(first.analysisId);
    await new AnalysisWorker(service).drain();
    expect((await service.get(retry.analysisId)).status).toBe('COMPLETED');
    const updated=await service.results(retry.analysisId,'clonalEvolution');
    expect(updated.result.analysisId).toBe(retry.analysisId);
    expect(updated.artifactId).not.toBe(original.artifactId);
    expect((await service.results(first.analysisId,'clonalEvolution')).result.analysisId)
      .toBe(first.analysisId);
  },120000);

  it('skips missing purity honestly rather than generating clone results',async()=>{
    const h=await upload(null);
    const run=await service.create(h.profileId,{
      modules:['clonalEvolution'],parameters:{clonalEvolution:{mutationMultiplicity:1}},
    });
    await new AnalysisWorker(service).drain();
    expect((await service.get(run.analysisId)).slots[0]).toMatchObject({
      status:'SKIPPED',skipReason:'MISSING_INPUT_FIELDS',artifactId:null,
    });
  },60000);
});
