import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request, { authorization } from './helpers/authenticatedApp.js';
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
const demoDrug = 'synthetic:paired-assay-agent';
const demoAssays = [0.25, 0.8].map((ratio, index) => ({
  cloneId: `clone-${index + 1}`,
  drugId: demoDrug,
  durationDays: 2,
  controlPopulations: [100, 120],
  treatedPopulations: [100 * ratio, 120 * ratio],
  evidenceIds: [`synthetic:paired-assay-${index + 1}`],
}));
const evidenceFixture = JSON.parse(readFileSync(new URL('../../contracts/fixtures/ClinicalEvidence.valid.json', import.meta.url)));

beforeAll(async()=>{
  db=await isolatedMongo();
  const executable=process.env.CLONAL_TEST_PYTHON ?? fileURLToPath(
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
    pipeline:{evaluate:async profile=>({
      status:'complete', profileId:profile.profileId, results:[],
      graph:{metadata:{provenance:{schemaVersion:'1.0.0',sources:[],softwareVersion:'synthetic-demo',notes:[]}}},
      // The synthetic assay source is injected here. The worker and Python modules use their real implementations.
      clinicalEvidence:demoAssays.map((assay,index)=>({
        ...evidenceFixture,
        evidenceId:assay.evidenceIds[0],
        sourceRecordId:assay.evidenceIds[0],
        molecularProfile:{mutationIds:[profile.mutations.find(mutation=>mutation.position===(index===0?100:124)).mutationId],description:null},
        cancerType:'SYNTHETIC', therapyIds:[demoDrug],
        publicationIds:['synthetic:demo-assay-source'], datasetVersion:'synthetic-demo-v1',
      })),
    })},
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

async function upload(purity=.8, {metadata={}, trunkAltReads=360}={}){
  const app=createApp({persistence:{models:db.models},analysis:{service},auth:{authService:{
    getUserById:async id=>({id,userId:id,name:'Synthetic demo',email:'demo@example.test',role:'doctor'}),
  }}});
  const c=await request(app).post('/api/v1/cases').send({displayLabel:'SYNTHETIC Clonal integration'});
  expect(c.status).toBe(201);
  const header='Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tt_ref_count\tt_alt_count\tt_depth';
  const rows=Array.from({length:36},(_,i)=>{
    const altReads = i < 24 ? trunkAltReads : 80;
    return ['TP53','GRCh38','7',100+i,100+i,'C','T','SYNTHETIC',1000-altReads,altReads,1000].join('\t');
  });
  const cn='sample_id,chromosome,start_position,end_position,total_copy_number,minor_copy_number,major_copy_number,genome_build\nSYNTHETIC,7,1,1000,2,1,1,GRCh38\n';
  const p=await request(app).post('/api/v1/cases/'+c.body.data.caseId+'/profiles')
    .field('options',JSON.stringify({metadata:{tumourPurity:purity,cancerType:'SYNTHETIC',metadata}}))
    .attach('file',Buffer.from([header,...rows].join('\n')),'synthetic.maf')
    .attach('copyNumber',Buffer.from(cn),'synthetic.csv');
  expect(p.status,JSON.stringify(p.body)).toBe(201);
  return {app,profileId:p.body.data.profile.profileId};
}

async function verifyDemoBrowser(app, analysisId, profileId, clones, relationships, jointId, joint, scenarios) {
  const frontend = new URL('../../frontend/',import.meta.url);
  const { chromium } = createRequire(new URL('package.json',frontend))('playwright');
  const { createServer } = await import(new URL('node_modules/vite/dist/node/index.js',frontend));
  const server = app.listen(0,'127.0.0.1');
  let vite, browser;
  try {
    await once(server,'listening');
    vite = await createServer({root:fileURLToPath(frontend),cacheDir:'node_modules/.vite-clonal-test',server:{host:'127.0.0.1',port:0,
      proxy:{'/api':{target:`http://127.0.0.1:${server.address().port}`}}}});
    await vite.listen();
    browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
    const page = await browser.newPage();
    await page.addInitScript(token=>globalThis.sessionStorage.setItem('helix.session',token),authorization.slice(7));
    const base = `${vite.resolvedUrls.local[0]}app/analyses/${analysisId}`;
    await page.goto(`${base}/evolution`);
    await page.getByRole('heading',{name:'Tumour Clonal Architecture'}).waitFor();
    const summary=page.getByRole('table',{name:'Clone summary'});
    for (const clone of clones) {
      const row = summary.getByRole('row').filter({has:page.getByRole('cell',{name:clone.cloneId,exact:true})}).first();
      await row.getByText(clone.classification,{exact:true}).waitFor();
      await row.getByRole('cell',{name:clone.cellularPrevalence.toFixed(3),exact:true}).first().waitFor();
    }
    await page.getByText('Synthetic fixture',{exact:true}).waitFor();
    await page.getByText('SYNTHETIC · Tumour purity 0.8',{exact:true}).waitFor();
    const stored=await request(app).get(`/api/v1/profiles/${profileId}/mutations?limit=50`);
    expect(stored.status).toBe(200);
    const branchVariant=stored.body.data.items.find(row=>clones[1].mutationIds.includes(row.mutationId));
    const inputRow=page.getByRole('table',{name:'Clonality mutation inputs'}).getByRole('row').filter({hasText:`${branchVariant.chromosome}:${branchVariant.position} `});
    await inputRow.getByRole('cell',{name:branchVariant.vaf.toFixed(4),exact:true}).waitFor();
    await inputRow.getByRole('cell',{name:`${branchVariant.totalCopyNumber} / ${branchVariant.minorCopyNumber}`,exact:true}).waitFor();
    await page.goto(`${base}/resistance`);
    await page.getByRole('heading',{name:'Resistance Radar'}).waitFor();
    for (const relationship of relationships) {
      const row = page.getByRole('row').filter({has:page.getByRole('cell',{name:relationship.cloneId,exact:true})});
      await row.getByText('SUPPORTED',{exact:true}).waitFor();
      await row.getByRole('cell',{name:relationship.score.toFixed(4),exact:true}).waitFor();
      await row.click();
      const assay=demoAssays.find(input=>input.cloneId===relationship.cloneId);
      const replicate=page.getByRole('table',{name:'Paired assay populations'}).getByRole('row').nth(1);
      await replicate.getByRole('cell',{name:String(assay.controlPopulations[0]),exact:true}).waitFor();
      await replicate.getByRole('cell',{name:String(assay.treatedPopulations[0]),exact:true}).waitFor();
      const provenance=page.getByText('synthetic-demo-v1',{exact:true});
      if(!await provenance.isVisible())await page.getByText('Assay evidence provenance',{exact:true}).click();
      await page.getByText('synthetic-demo-v1',{exact:true}).waitFor();
    }
    await page.goto(`${vite.resolvedUrls.local[0]}app/analyses/${jointId}/evolution`);
    await page.getByRole('heading',{name:'Prevalence and tree feasibility by sample'}).waitFor();
    await page.getByRole('table',{name:'Per-sample clone prevalence'}).getByRole('row').nth(1)
      .getByRole('cell',{name:joint.prevalences[0][0].toFixed(3),exact:true}).waitFor();
    await page.getByRole('button',{name:'Compute joint diagnostics'}).click();
    await page.getByText(joint.multiplicityWeighting,{exact:true}).waitFor();
    await page.goto(`${base}/simulator`);
    await page.getByText('Advanced numerical inputs and saved runs',{exact:true}).click();
    const [treated,control]=scenarios;
    await page.getByRole('row').filter({hasText:treated.analysisId}).getByRole('button',{name:'View',exact:true}).click();
    const pairedPlot=page.locator('section').filter({hasText:'POPULATION TRAJECTORIES (RELATIVE BURDEN)'}).locator('.js-plotly-plot');
    await pairedPlot.waitFor();
    const plotted=await pairedPlot.evaluate(node=>node.data.map(series=>({name:series.name,values:Array.from(series.y)})));
    expect(plotted).toContainEqual({name:'SIMULATED treated · clone-1',values:treated.populationTrajectories[0].values});
    expect(plotted).toContainEqual({name:'SIMULATED untreated · clone-1',values:treated.simulatedControl.populationTrajectories[0].values});
    await page.getByText('Simulated scenario parameters and provenance',{exact:true}).click();
    await page.getByText(`Rate source ${treated.scenarioConfiguration.parameterProvenance} · Population unit ${treated.populationUnit}`,{exact:true}).waitFor();
    await page.getByRole('cell',{name:treated.modelParameters[0].name,exact:true}).waitFor();
    await page.getByRole('row').filter({hasText:control.analysisId}).getByRole('button',{name:'Compare',exact:true}).click();
    const comparison=page.locator('section').filter({hasText:'SIMULATED SCENARIO COMPARISON (TOTAL BURDEN)'});
    const plot=comparison.locator('.js-plotly-plot');
    await plot.waitFor();
    expect(await plot.evaluate(node=>node.data.map(series=>Array.from(series.y))))
      .toEqual([treated.totalTumourBurden,control.totalTumourBurden]);
  } finally {
    await browser?.close();
    await vite?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}

describe('uploaded MAF ? MongoDB ? actual Python service ? validated worker artifacts',()=>{
  it('serves computed trunk, low-VAF branch and paired-assay ratios for the labeled synthetic demo',async()=>{
    const {app,profileId} = await upload(0.8,{
      trunkAltReads:400,
      metadata:{syntheticFixture:true,quantitativeResponseAssays:demoAssays},
    });
    const run = await request(app).post(`/api/v1/profiles/${profileId}/analyses`).send({
      modules:['clinicalEvidence','resistanceForecast'],
      parameters:{clonalEvolution:{mutationMultiplicity:1},resistanceForecast:{drugIds:[demoDrug]}},
    });
    expect(run.status,JSON.stringify(run.body)).toBe(202);
    const {analysisId} = run.body.data;
    await new AnalysisWorker(service).drain();
    const base = `/api/v1/analyses/${analysisId}`;
    const status = await request(app).get(`${base}/status`);
    expect(status.body.data.status,JSON.stringify(status.body.data.modules)).toBe('COMPLETED');
    const evolution = await request(app).get(`${base}/results/clonalEvolution`);
    expect(evolution.status).toBe(200);
    expect(evolution.body.data.clonalInputs).toEqual({mutationMultiplicity:1});
    const {clones} = evolution.body.data.result.data;
    expect(clones).toHaveLength(2);
    expect(clones[0]).toMatchObject({cloneId:'clone-1',classification:'TRUNK'});
    expect(clones[0].cellularPrevalence).toBeCloseTo(1);
    expect(clones[1]).toMatchObject({cloneId:'clone-2',classification:'BRANCH',parentCloneId:'clone-1'});
    expect(clones[1].cellularPrevalence).toBeCloseTo(0.2);
    const resistance = await request(app).get(`${base}/results/resistanceForecast`);
    expect(resistance.status).toBe(200);
    const {relationships} = resistance.body.data.result.data;
    expect(relationships).toHaveLength(2);
    for (const [index,relationship] of relationships.entries()) {
      expect(relationship).toMatchObject({cloneId:demoAssays[index].cloneId,drugId:demoDrug,status:'SUPPORTED',supportingEvidenceIds:demoAssays[index].evidenceIds});
      expect(relationship.score).toBeCloseTo(index===0?0.25:0.8);
    }
    const baselineDiagnostics=await request(app).post(`${base}/results/clonalEvolution/joint-report`);
    expect(baselineDiagnostics.status).toBe(404);
    const advanced=await request(app).post(`/api/v1/profiles/${profileId}/analyses`).send({
      modules:['clonalEvolution'],parameters:{clonalEvolution:{inferMultiplicity:true,mutationMultiplicity:1}},
    });
    expect(advanced.status).toBe(202);
    await new AnalysisWorker(service).drain();
    const jointId=advanced.body.data.analysisId;
    const diagnostics=await request(app).post(`/api/v1/analyses/${jointId}/results/clonalEvolution/joint-report`);
    expect(diagnostics.status,JSON.stringify(diagnostics.body)).toBe(200);
    const joint=diagnostics.body.data;
    expect(joint).toMatchObject({focusSampleId:'SYNTHETIC',sampleIds:['SYNTHETIC'],clinicalValidation:false});
    expect(joint.observations).toHaveLength(36);
    if(process.env.MED03_BROWSER==='true'){
      const scenarios=[];
      for(const treated of [true,false]) {
        const sim=await request(app).post(`${base}/simulations`).send({configuration:{
          timeUnit:'days',timePoints:[0,1,2],
          hypotheticalTherapySchedule:treated ? [{drugId:demoDrug,startTime:0,endTime:2,exposure:null,exposureUnit:null}] : [],
          scenarioConfiguration:{parameterProvenance:'hypothetical',netGrowthRatesPerDay:{'clone-1':0.1,'clone-2':0.1},
            drugKillRatesPerDay:treated ? {[demoDrug]:{'clone-1':0.3,'clone-2':0.1}} : {}},
        }});
        expect(sim.status,JSON.stringify(sim.body)).toBe(202);
        await new AnalysisWorker(service).drain();
        const child=`/api/v1/analyses/${sim.body.data.simulationId}`;
        const childStatus=await request(app).get(`${child}/status`);
        expect(childStatus.body.data.status,JSON.stringify(childStatus.body.data.modules)).toBe('COMPLETED');
        expect(childStatus.body.data.modules.find(slot=>slot.moduleId==='clinicalEvidence').reusedFrom).toBe(analysisId);
        const result=await request(app).get(`${child}/results/simulation`);
        expect(result.status,JSON.stringify(result.body)).toBe(200);
        scenarios.push(result.body.data.result.data);
      }
      expect(scenarios[0].totalTumourBurden.at(-1)).toBeLessThan(scenarios[1].totalTumourBurden.at(-1));
      expect(scenarios[0].simulatedControl.totalTumourBurden).toEqual(scenarios[1].totalTumourBurden);
      await verifyDemoBrowser(app,analysisId,profileId,clones,relationships,jointId,joint,scenarios);
    }
  },120000);

  it('executes and persists all three Clonal modules with explicit hypothetical simulation',async()=>{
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
