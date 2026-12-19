import { spawn, execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test, expect } from 'vitest';
import request, { authorization, createTestApp } from './helpers/authenticatedApp.js';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { analysisModels, initializeAnalyses } from '../src/models/analysis.js';
import { analysisService } from '../src/modules/analysis/analysis.service.js';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';
import { registerTumorResearch } from '../src/modules/analysis/tumorResearch.adapter.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
import { validateContract } from '../src/contracts/validator.js';

const root = fileURLToPath(new URL('../../',import.meta.url));
const prefix = process.env.MED03_PCAWG_PREFIX;
const stateless = process.env.MED03_STATELESS_ONLY === "true";
const executable = process.env.CLONAL_TEST_PYTHON ?? 'python';
const expected = JSON.parse(readFileSync(new URL('../../ml/signatures/phase1_completion_results.json',import.meta.url)));

function oraOracle(text, sample) {
  const code = [
    'import json,sys,tempfile',
    'from pathlib import Path',
    'from ml.prediction.tumor_maf import TumorMetadata,analyze_tumor_maf',
    'with tempfile.TemporaryDirectory() as folder:',
    '    maf=Path(folder)/"public.maf"',
    '    maf.write_bytes(sys.stdin.buffer.read())',
    '    metadata=TumorMetadata(sys.argv[1],"PCAWG imported assembly","Pinned PCAWG consensus",True,"WGS",True,"PCAWG annotation")',
    '    print(json.dumps(analyze_tumor_maf(maf,"GRCh37",metadata).reactome_enrichment.data["pathways"]))',
  ].join('\n');
  return JSON.parse(execFileSync(executable, ['-B','-c',code,sample], {cwd:root,input:text,maxBuffer:8*1024*1024}));
}

async function verifyEligiblePrediction(page, origin, app, service) {
  const code = [
    'import json,os',
    'from pathlib import Path',
    'from ml.signatures.fasta_index import indexed_fasta',
    'from ml.prediction import competition_model as model',
    'with indexed_fasta(Path(os.environ["REFERENCE_FASTA_GRCH37"])) as fasta:',
    '    ref=fasta["17" if "17" in fasta else "chr17"][7577120:7577121]',
    'print(json.dumps({"ref":ref,"genes":json.loads(model.ARTIFACT.read_bytes())["featureSpec"]["genes"]}))',
  ].join('\n');
  const {ref,genes}=JSON.parse(execFileSync(executable,['-B','-c',code],{cwd:root}));
  const alt=[...'ACGT'].find(base=>base!==ref);
  const sample='SYNTHETIC_PANEL';
  const maf=Buffer.from('Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tVariant_Classification\n'
    +`TP53\tGRCh37\t17\t7577121\t7577121\t${ref}\t${alt}\t${sample}\tMissense_Mutation\n`);
  const created=await request(app).post('/api/v1/cases').send({displayLabel:'SYNTHETIC eligible panel fixture'});
  expect(created.status).toBe(201);
  const uploaded=await request(app).post(`/api/v1/cases/${created.body.data.caseId}/profiles`)
    .field('options',JSON.stringify({genomeBuild:'GRCh37',metadata:{sequencingType:'PANEL',cancerType:'breast',sampleType:'PRIMARY',
      metadata:{syntheticFixture:true,med03:{assay:'METABRIC_173',somaticOnly:true,reportComplete:true,callableGenes:genes,
        annotationSource:'Synthetic fixture annotation',provenance:'Synthetic verified panel fixture'}}}})).attach('file',maf,'synthetic-panel.maf');
  expect(uploaded.status,JSON.stringify(uploaded.body)).toBe(201);
  const run=await request(app).post(`/api/v1/profiles/${uploaded.body.data.profile.profileId}/analyses`).send({modules:['tumorResearch']});
  expect(run.status).toBe(202);
  await new AnalysisWorker(service).drain();
  const {analysisId}=run.body.data;
  const api=await request(app).get(`/api/v1/analyses/${analysisId}/results/tumorResearch`);
  expect(api.status,JSON.stringify(api.body)).toBe(200);
  const prediction=api.body.data.result.data.stages.prediction;
  expect(prediction.status,JSON.stringify(prediction)).toBe('completed');
  const score=prediction.data;
  await page.goto(`${origin}app/analyses/${analysisId}/predictions`);
  await page.getByText('Synthetic fixture',{exact:true}).waitFor();
  await page.getByText(`Basal probability ${(score.basal_probability*100).toFixed(2)}% · Classification threshold ${(score.threshold*100).toFixed(2)}%`,{exact:false}).waitFor();
  await page.getByText(`Applicability ${score.applicability.replaceAll('_',' ')}`,{exact:false}).waitFor();
  await page.getByText('Exact model explanation',{exact:true}).click();
  const first=score.explanation.stumps[0];
  await page.getByRole('row').filter({has:page.getByRole('cell',{name:first.feature,exact:true})}).first()
    .getByRole('cell',{name:first.logit_increment.toPrecision(4),exact:true}).first().waitFor();
}

async function verifyBrowser(app, caseId, fixture, service, stages) {
  const requireFrontend = createRequire(new URL('../../frontend/package.json',import.meta.url));
  const { chromium } = requireFrontend('playwright');
  const { createServer } = await import(new URL('../../frontend/node_modules/vite/dist/node/index.js',import.meta.url));
  const express = app.listen(0,'127.0.0.1');
  let browser, vite;
  try {
    await once(express,'listening');
    vite = await createServer({root:fileURLToPath(new URL('../../frontend',import.meta.url)),
      server:{host:'127.0.0.1',port:0,proxy:{'/api':{target:'http://127.0.0.1:'+express.address().port}}}});
    await vite.listen();
    browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
    const page = await browser.newPage();
    await page.addInitScript(token=>globalThis.sessionStorage.setItem('helix.session',token),authorization.slice(7));
    const origin=vite.resolvedUrls.local[0];
    await page.goto(origin+`app/cases/${caseId}/upload`);
    await page.locator('input[type=file]').first().setInputFiles({name:'pcawg-browser.maf.gz',mimeType:'application/gzip',buffer:gzipSync(fixture.text)});
    await page.getByRole('button',{name:'Inspect file'}).click();
    await page.getByRole('button',{name:'Configure metadata'}).click();
    await page.getByLabel('Genome build').selectOption('GRCh37');
    await page.getByLabel('Sequencing type').selectOption('WGS');
    await page.getByLabel('Somatic report source').fill('Checksum-pinned PCAWG WGS consensus calls');
    await page.getByLabel('Gene annotation source').fill('PCAWG public consensus annotation');
    await page.getByLabel('Verified somatic-only report').check();
    await page.getByLabel('Complete report for the declared assay').check();
    await page.getByRole('button',{name:'Preview normalized records'}).click();
    await page.getByRole('button',{name:'Review & confirm'}).click();
    const profileResponse=page.waitForResponse(res=>res.request().method()==='POST'&&res.url().includes(`/cases/${caseId}/profiles`)&&res.ok());
    await page.getByRole('button',{name:'Persist genomic profile'}).click();
    const {data:{profile}}=await (await profileResponse).json();
    expect(profile.mutationCount).toBe(16167);
    await page.goto(origin+`app/profiles/${profile.profileId}/analyze`);
    await page.getByLabel('Include experimental STRING propagation').check();
    const launchResponse=page.waitForResponse(res=>res.request().method()==='POST'&&res.url().includes(`/profiles/${profile.profileId}/analyses`)&&res.ok());
    await page.getByRole('button',{name:'Launch analysis'}).click();
    const {data:{analysisId}}=await (await launchResponse).json();
    await new AnalysisWorker(service).drain();
    const base=origin+`app/analyses/${analysisId}`;
    const resultResponse=page.waitForResponse(res=>res.url().includes(`/analyses/${analysisId}/results/tumorResearch`)&&res.ok());
    await page.goto(base+'/pathways');
    const actual=await (await resultResponse).json();
    const browserStages=actual.data.result.data.stages;
    expect(browserStages.sbs96_spectrum.data.counts).toEqual(stages.sbs96_spectrum.data.counts);
    expect(browserStages.id83_spectrum.data.counts).toEqual(stages.id83_spectrum.data.counts);
    await page.getByText('Coverage 100%', {exact:true}).waitFor();
    await page.getByRole('heading',{name:'Reactome over-representation'}).waitFor();
    await page.getByText('2722 tested pathways', {exact:false}).waitFor();
    await page.getByText('4 of 107 input genes', {exact:false}).waitFor();
    const firstPathway=browserStages.reactome_enrichment.data.pathways[0];
    const pathwayRow=page.getByRole('row').filter({has:page.getByRole('link',{name:firstPathway.pathwayId,exact:true})});
    await pathwayRow.getByRole('cell',{name:`${firstPathway.overlap} / ${firstPathway.pathwaySize}`,exact:true}).waitFor();
    await pathwayRow.getByRole('cell',{name:firstPathway.qValue.toPrecision(4),exact:true}).first().waitFor();
    const network=browserStages.string_influence.data;
    await page.getByText(`Minimum STRING evidence score ${network.graph.confidence} / 1000`,{exact:false}).waitFor();
    const firstNetwork=network.pathways[0];
    await page.getByRole('row').filter({hasText:`${firstNetwork.name} (${firstNetwork.pathwayId})`})
      .getByRole('cell',{name:firstNetwork.network.excessMean.toPrecision(4),exact:true}).waitFor();
    await page.getByText('Gene contributions to propagated scores',{exact:true}).click();
    const attribution=Object.values(network.attributions)[0].sources[0];
    await page.getByText(`${attribution.gene} · ${attribution.score.toPrecision(4)}`,{exact:true}).first().waitFor();
    await page.getByText('STRING edge confidence',{exact:false}).click();
    const edge=network.displayGraph.edges[0];
    await page.getByRole('row').filter({has:page.getByRole('cell',{name:edge.source,exact:true})})
      .filter({has:page.getByRole('cell',{name:edge.target,exact:true})})
      .getByRole('cell',{name:edge.weight.toPrecision(4),exact:true}).waitFor();
    if(process.env.MED03_ACCEPTANCE_RESULTS)await page.screenshot({path:process.env.MED03_ACCEPTANCE_RESULTS+'.png'});
    await page.goto(base+'/signatures');
    await page.getByRole('heading',{name:'SBS96',exact:true}).waitFor();
    await page.getByText('Observed SBS96',{exact:true}).waitFor();
    await page.getByRole('heading',{name:'ID83',exact:true}).waitFor();
    await page.getByText('Observed ID83',{exact:true}).waitFor();
    for(const [title,prefix] of [['SBS96','sbs96'],['ID83','id83']]) {
      const section=page.locator('section').filter({has:page.getByRole('heading',{name:title,exact:true})});
      const spectrum=browserStages[`${prefix}_spectrum`].data;
      const fit=browserStages[`${prefix}_activities`].data;
      const uncertainty=fit.exposureUncertainty;
      expect(uncertainty).toMatchObject({resamples:200,seed:42,confidenceLevel:0.95});
      expect(Object.keys(uncertainty.signatures)).toHaveLength(fit.signatures?.length ?? Object.keys(fit.attributedCounts).length);
      await section.getByText(`${spectrum.accepted.toLocaleString()} classified mutations`,{exact:false}).waitFor();
      await section.getByText(`Research fit · ${fit.fittingMethod}`,{exact:false}).waitFor();
      await section.getByText(`Reconstruction cosine ${(fit.reconstruction?.cosineSimilarity ?? fit.reconstructionCosine).toPrecision(4)}`,{exact:false}).waitFor();
      await section.getByText('Signature exposure intervals',{exact:true}).waitFor();
      await section.getByText('Signature weights',{exact:false}).click();
      const strongest=fit.signatures
        ? [...fit.signatures].sort((a,b)=>b.attributedMutationCount-a.attributedMutationCount)[0]
        : Object.entries(fit.attributedCounts).sort(([,a],[,b])=>b-a).map(([signatureId,attributedMutationCount])=>({signatureId,attributedMutationCount}))[0];
      const exposure=strongest.exposure ?? strongest.attributedMutationCount/Object.values(fit.attributedCounts).reduce((sum,count)=>sum+count,0);
      const signature=section.getByRole('row').filter({has:page.getByRole('cell',{name:strongest.signatureId,exact:true})});
      await signature.getByRole('cell',{name:`${(exposure*100).toFixed(2)}%`,exact:true}).first().waitFor();
      const bounds=uncertainty.signatures[strongest.signatureId];
      await signature.getByRole('cell',{name:`${(bounds.lower*100).toFixed(2)}% to ${(bounds.upper*100).toFixed(2)}%`,exact:true}).waitFor();
    }
    await page.goto(base+'/predictions');
    await page.getByText(/Prediction unavailable.*unsupported assay/).waitFor();
    await page.getByText(`Model ${actual.data.result.data.input.predictionContext.model_version}`,{exact:true}).waitFor();
    await verifyEligiblePrediction(page,origin,app,service);
  } finally {
    await browser?.close();
    await vite?.close();
    await new Promise(resolve=>express.close(resolve));
  }
}

test.skipIf(!prefix)('public PCAWG native MAF.gz preserves exact histograms through the real scientific service',async()=>{
  const previousUrl=process.env.SIGNATURE_ML_SERVICE_URL;
  const db=stateless ? null : await isolatedMongo();
  let python;
  try {
    const fixture = JSON.parse(execFileSync(executable, ['-B','-c',String.raw`import csv,io,json,sys
from pathlib import Path
from ml.signatures.real_vcf import maf_first_aliquot
sample,rows=maf_first_aliquot(Path(sys.argv[1]))
stream=io.StringIO()
writer=csv.DictWriter(stream,fieldnames=list(rows[0]),delimiter="\t")
writer.writeheader()
writer.writerows(rows)
print(json.dumps({"sample":sample,"text":stream.getvalue()}))`,prefix], {cwd:root,maxBuffer:32*1024*1024}));
    python=spawn(executable,['-B','-u','-c',`import socket,uvicorn,traceback
from app.scientific_main import app,error
async def report_error(request, exc):
    traceback.print_exception(exc)
    return await error(request,exc)
for kind in tuple(app.exception_handlers):
    app.add_exception_handler(kind,report_error)
s=socket.socket()
s.bind(("127.0.0.1",0))
print(s.getsockname()[1],flush=True)
uvicorn.Server(uvicorn.Config(app,log_level="error")).run(sockets=[s])`],{cwd:root,stdio:['ignore','pipe','inherit']});
    const port=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Science startup timeout')),45000);
      python.on('error',e=>{clearTimeout(timer);reject(e);});
      python.on('exit',c=>{clearTimeout(timer);reject(new Error('Science service exited: '+c));});
      python.stdout.once('data',chunk=>{clearTimeout(timer);resolve(Number(String(chunk).trim()));});
    });
    process.env.SIGNATURE_ML_SERVICE_URL='http://127.0.0.1:'+port;
    for(let i=0;i<100;i++){
      try{if((await globalThis.fetch(process.env.SIGNATURE_ML_SERVICE_URL+'/health')).ok)break;}catch{/* startup */}
      await new Promise(r=>setTimeout(r,100));
    }
    const options={genomeBuild:'GRCh37',selectedSample:fixture.sample,
      metadata:{sequencingType:'WGS',metadata:{med03:{somaticOnly:true,reportComplete:true,
        annotationSource:'PCAWG public consensus annotation',provenance:'Checksum-pinned PCAWG WGS consensus calls'}}}};
    const started=performance.now();
    let research,browserFixture;
    if (stateless) {
      const app=createTestApp();
      const normalized=await request(app).post('/api/v1/ingestion/normalize')
        .field('options',JSON.stringify(options)).attach('file',gzipSync(fixture.text),'unseen.maf.gz');
      expect(normalized.status,JSON.stringify(normalized.body).slice(0,600)).toBe(200);
      const profile=normalized.body.data.profile;
      expect(profile.mutations).toHaveLength(16167);
      const registry=registerTumorResearch(new ModuleRegistry());
      research=await registry.get('tumorResearch').handler({analysisId:'analysis:stateless-public-fixture',profile,
        configuration:{network:true}});
    } else {
      const models=analysisModels(db.connection);await initializeAnalyses(models);
      const service=analysisService(db.models,{models});
      // The public worker deliberately sanitizes errors. Retain the failing boundary in test output.
      const diagnostics=[];
      const entry=service.registry.get('tumorResearch');
      const handler=entry.handler;
      entry.handler=async (...args)=>{
        try{return await handler(...args);}catch(error){diagnostics.push(`Python boundary: ${error.stack}`);throw error;}
      };
      const store=service.storeArtifact;
      service.storeArtifact=async (...args)=>{
        try{return await store(...args);}catch(error){diagnostics.push(`Artifact boundary: ${error.stack}`);throw error;}
      };
      const app=createTestApp({persistence:{models:db.models},analysis:{service},auth:{authService:{
        getUserById: async id=>({id,userId:id,name:'Research validation',email:'validation@example.test',role:'doctor'}),
      }}});
      const c=await request(app).post('/api/v1/cases').send({displayLabel:'PCAWG public validation'});
      expect(c.status).toBe(201);
      const p=await request(app).post('/api/v1/cases/'+c.body.data.caseId+'/profiles')
        .field('options',JSON.stringify(options)).attach('file',gzipSync(fixture.text),'unseen.maf.gz');
      expect(p.status,JSON.stringify(p.body)).toBe(201);
      expect(p.body.data.profile.mutationCount).toBe(16167);
    const ran=await request(app).post('/api/v1/profiles/'+p.body.data.profile.profileId+'/analyses')
      .send({modules:['tumorResearch','clonalEvolution'],parameters:{tumorResearch:{network:true}}});
    expect(ran.status,JSON.stringify(ran.body)).toBe(202);
    const id=ran.body.data.analysisId;
    await new AnalysisWorker(service).drain();
    const status=await request(app).get('/api/v1/analyses/'+id+'/status');
    expect(status.body.data.status,[...diagnostics,JSON.stringify(status.body.data.modules)].join('\n')).toBe('PARTIALLY_COMPLETED');
    expect(status.body.data.modules.find(m=>m.moduleId==='clonalEvolution').skipReason).toBe('MISSING_INPUT_FIELDS');
    const response=await request(app).get('/api/v1/analyses/'+id+'/results/tumorResearch');
    expect(response.status,JSON.stringify(response.body)).toBe(200);
      research=response.body.data.result;
      browserFixture={app,caseId:c.body.data.caseId,service};
    }
    const {stages,stageMs}=research.data;
    expect(validateContract('TumorResearchResult',research).valid).toBe(true);
    const falseScore=structuredClone(research);
    falseScore.data.stages.prediction.data={basal_probability:0.5};
    expect(validateContract('TumorResearchResult',falseScore).valid).toBe(false);
    expect(stages.sbs96_spectrum.data.counts).toEqual(expected.realSBS96.nativeMaf.publishedSpectrum);
    expect(stages.id83_spectrum.data.counts).toEqual(expected.realID83.localCounts);
    expect(stages.sbs96_activities.status).toBe('completed');
    expect(stages.id83_activities.status).toBe('completed');
    expect(stages.id83_activities.data.referenceSHA256 ?? stages.id83_activities.data.reference_sha256).toBe(expected.realID83.referenceSHA256);
    for (const [signature, activity] of Object.entries(expected.realID83.fit.attributedCounts)) {
      expect(stages.id83_activities.data.attributedCounts[signature]).toBeCloseTo(activity, 8);
    }
    expect(stages.reactome_enrichment.data.testedPathways).toBe(2722);
    expect(stages.string_influence.data.observedGraphCoverage).toEqual({nodes:204,query_genes:107,query_genes_in_graph:4});
    expect(stages.prediction).toMatchObject({status:'prediction_unavailable',data:null,reasons:expect.arrayContaining(['unsupported_assay'])});
    const latencyMs=performance.now()-started;
    const oracle=oraOracle(fixture.text,fixture.sample);
    expect(stages.reactome_enrichment.data.pathways).toEqual(oracle);
    const browserEnabled=Boolean(browserFixture&&process.env.MED03_BROWSER==='true');
    if(browserEnabled)await verifyBrowser(browserFixture.app,browserFixture.caseId,fixture,browserFixture.service,stages);
    const summary={status:'passed',mode:stateless?'public-normalize-and-real-ml':'persisted-worker',nativeGzip:true,inputAlleles:16167,sbs96ExactBins:96,id83ExactBins:83,
      oraPathways:2722,oraExactOrderedRows:oracle.length,stageMs,latencyMs,resultBytes:Buffer.byteLength(JSON.stringify(research)),
      nodePeakRssBytes:process.resourceUsage().maxRSS*1024,browser:browserEnabled?'passed':'not_executed',
      prediction:stages.prediction.status,clonality:stateless?'not_executed':'MISSING_INPUT_FIELDS'};
    if(process.env.MED03_ACCEPTANCE_RESULTS)writeFileSync(process.env.MED03_ACCEPTANCE_RESULTS,JSON.stringify(summary,null,2)+'\n');
  } finally {
    if(previousUrl===undefined)delete process.env.SIGNATURE_ML_SERVICE_URL;
    else process.env.SIGNATURE_ML_SERVICE_URL=previousUrl;
    python?.kill();
    await db?.close();
  }
},240000);
