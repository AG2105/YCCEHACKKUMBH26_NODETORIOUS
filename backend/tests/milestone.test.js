import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signJwt, verifyJwt } from '../src/modules/auth/jwt.js';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { analysisHarness } from './helpers/analysisHarness.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
import { consolidate, projectArtifact } from '../src/modules/reports/report.service.js';
import { registerScientificAdapters, clonalReadiness } from '../src/modules/analysis/scientificAdapters.js';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';
import { combinedGraph } from '../src/modules/analysis/graphAdapter.js';
import { requestJson, BoundedCache } from '../src/clients/http.js';
import { StringClient } from '../src/integrations/string/stringClient.js';
import { ReactomeClient } from '../src/integrations/reactome/reactomeClient.js';
import { AlphaFoldClient } from '../src/integrations/alphafold/alphafoldClient.js';
import { validateContract } from '../src/contracts/validator.js';
import { verifyGoogleIdToken } from '../src/modules/auth/google.client.js';
const secret='synthetic-milestone-secret-at-least-32-characters';
const bearer=sub=>`Bearer ${signJwt({sub},secret)}`;
let db,app;
beforeAll(async()=>{db=await isolatedMongo();app=createApp({auth:{jwtSecret:secret},persistence:{models:db.models},databaseState:()=>1});},120000);
afterAll(async()=>db?.close());
const fixture=async name=>JSON.parse(await readFile(new URL(`../../contracts/fixtures/${name}.valid.json`,import.meta.url),'utf8'));
describe('resource ownership boundary',()=>{
 it('rejects anonymous resources while keeping health public',async()=>{
  for(const route of ['/cases','/profiles/profile:test/mutations','/analyses/analysis:test/events','/analysis/modules'])expect((await request(app).get(`/api/v1${route}`)).status).toBe(401);
  expect((await request(app).get('/api/v1/health')).status).toBe(200);
 });
 it('isolates creation, listing, mutations, evidence, cancellation and SSE by case owner',async()=>{
  const owner=bearer('owner-a'),intruder=bearer('owner-b');
  const c=await request(app).post('/api/v1/cases').set('Authorization',owner).send({displayLabel:'SYNTHETIC owned case'});expect(c.status).toBe(201);
  const id=c.body.data.caseId;
  expect((await request(app).get(`/api/v1/cases/${id}`).set('Authorization',intruder)).status).toBe(404);
  expect((await request(app).patch(`/api/v1/cases/${id}`).set('Authorization',owner).send({ownerId:'owner-b'})).status).toBe(400);
  expect((await request(app).get('/api/v1/cases').set('Authorization',intruder)).body.data.items).toEqual([]);
  const maf=Buffer.from('Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\nBRAF\tGRCh38\t7\t140753336\t140753336\tA\tT\tSYNTHETIC\n');
  const p=await request(app).post(`/api/v1/cases/${id}/profiles`).set('Authorization',owner).attach('file',maf,'synthetic.maf');expect(p.status).toBe(201);
  const profileId=p.body.data.profile.profileId;
  for(const path of ['','/mutations','/quality','/genome-browser'])expect((await request(app).get(`/api/v1/profiles/${profileId}${path}`).set('Authorization',intruder)).status).toBe(404);
  expect((await request(app).post(`/api/v1/profiles/${profileId}/clinical-evidence`).set('Authorization',intruder).send({})).status).toBe(404);
  const a=await request(app).post(`/api/v1/profiles/${profileId}/analyses`).set('Authorization',owner).send({modules:['prediction']});expect(a.status).toBe(202);
  const aid=a.body.data.analysisId;
  for(const path of ['/events','/report','/summary','/results'])expect((await request(app).get(`/api/v1/analyses/${aid}${path}`).set('Authorization',intruder)).status).toBe(404);
  expect((await request(app).post(`/api/v1/analyses/${aid}/cancel`).set('Authorization',intruder)).status).toBe(404);
  expect((await request(app).get(`/api/v1/analyses/${aid}/summary`).set('Authorization',owner)).status).toBe(200);
  expect((await request(app).post(`/api/v1/analyses/${aid}/cancel`).set('Authorization',owner)).status).toBe(202);
 });
 it('quarantines ownerless historical records',async()=>{
  const id='case:00000000-0000-4000-8000-000000000001';await db.models.Case.create({caseId:id,displayLabel:'Legacy synthetic'});
  expect((await request(app).get(`/api/v1/cases/${id}`).set('Authorization',bearer('owner-a'))).status).toBe(404);
 });
});
describe('strict authentication',()=>{
 it('rejects valid signatures with missing claims, wrong algorithm, expired tokens or wrong audience',()=>{
  const forge=(header,payload)=>{const input=[header,payload].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');return `${input}.${createHmac('sha256',secret).update(input).digest('base64url')}`;};
  const now=Math.floor(Date.now()/1000),valid={sub:'user',iat:now,exp:now+60,iss:'med03',aud:'med03-api'};
  expect(verifyJwt(forge({alg:'HS256',typ:'JWT'},valid),secret)?.sub).toBe('user');
  for(const payload of [{...valid,exp:undefined},{...valid,sub:undefined},{...valid,aud:'unrelated'},{...valid,exp:now},{...valid,iss:'unrelated'}])expect(verifyJwt(forge({alg:'HS256',typ:'JWT'},payload),secret)).toBeNull();
  expect(verifyJwt(forge({alg:'none',typ:'JWT'},valid),secret)).toBeNull();
 });
 it('fails Google closed without configuration or with unrelated audience/issuer/expiry',async()=>{
  await expect(verifyGoogleIdToken('synthetic',{clientId:''})).rejects.toThrow();
  const valid={aud:'client',iss:'https://accounts.google.com',exp:Date.now()/1000+300,sub:'user',email:'synthetic@example.invalid',email_verified:true};
  for(const delta of [{aud:'other'},{iss:'other'},{exp:1},{email_verified:false}])await expect(verifyGoogleIdToken('synthetic',{clientId:'client',fetchImpl:async()=>({ok:true,json:async()=>({...valid,...delta})})})).rejects.toThrow();
 });
});
describe('provider semantics and transport',()=>{
 it('bounds full JSON body parsing, cancellation, response sizes, transient retries and cache size',async()=>{
  await expect(requestJson('https://example.invalid',{timeoutMs:10,fetchImpl:async()=>({ok:true,json:()=>new Promise(()=>{})})})).rejects.toMatchObject({code:'TIMEOUT'});
  await expect(requestJson('https://example.invalid',{maxBytes:2,fetchImpl:async()=>new globalThis.Response('123')})).rejects.toMatchObject({code:'RESPONSE_TOO_LARGE'});
  let attempts=0;expect(await requestJson('https://example.invalid',{retries:1,fetchImpl:async()=>++attempts===1?new globalThis.Response('{}',{status:503}):new globalThis.Response('{"ok":true}')})).toEqual({ok:true});expect(attempts).toBe(2);
  const cache=new BoundedCache(2);cache.set('a',1);cache.set('b',2);cache.set('c',3);expect(cache.has('a')).toBe(false);expect(cache.size).toBe(2);
 });
 it('never labels STRING proteins as genes and resolves Reactome through UniProt',async()=>{
  const network=new StringClient()._normalizeNetwork([{preferredName_A:'TP53',preferredName_B:'BRCA1',stringId_A:'9606.ENSP00000269305',stringId_B:'9606.ENSP00000418960',score:.99}],700);
  expect(network.nodes.every(n=>n.ensemblGeneId===null&&n.ensemblProteinId.startsWith('ENSP'))).toBe(true);
  let url;const reactome=new ReactomeClient({uniprotClient:{fetchByGeneSymbol:async()=>({uniprotAccession:'P04637'})},fetchImpl:async u=>{url=u;return new globalThis.Response(JSON.stringify([{stId:'R-HSA-109581',displayName:'Apoptosis'}]));}});
  expect((await reactome.fetchPathwaysForGene('TP53'))[0].pathwayId).toBe('R-HSA-109581');expect(url).toContain('/mapping/UniProt/P04637/');
  await expect(new ReactomeClient({uniprotClient:{fetchByGeneSymbol:async()=>null}}).fetchPathwaysForGene('TP53')).rejects.toThrow();
 });
 it('uses current AlphaFold model fields and does not invent download URLs',async()=>{
  const client=new AlphaFoldClient({fetchImpl:async()=>new globalThis.Response(JSON.stringify([{modelEntityId:'AF-P04637-F1',sequenceStart:1,sequenceEnd:393,cifUrl:'https://example.org/model.cif'}]))});
  expect(await client.fetchPrediction('P04637')).toMatchObject({structureId:'AF-P04637-F1',coverageEnd:393});
 });
});
describe('canonical analytical integration',()=>{
 it('retains original mutation IDs and every transcript in annotation artifacts',async()=>{
  const profile=await fixture('MutationProfile'),registry=new ModuleRegistry(),vep={annotateMutations:async mutations=>new Map(mutations.map(m=>[m.mutationId,{vepRecord:{id:'provider-id',transcript_consequences:[{transcript_id:'ENST1',gene_id:'ENSG1',consequence_terms:['missense_variant']},{transcript_id:'ENST2',gene_id:'ENSG1',consequence_terms:['synonymous_variant']}]}}]))};
  registerScientificAdapters(registry,{vep});const result=await registry.get('annotations').handler({profile,analysisId:'analysis:test',moduleId:'annotations'});
  expect(result.data[0].mutationId).toBe(profile.mutations[0].mutationId);expect(result.data[0].transcriptAnnotations).toHaveLength(2);expect(validateContract('ModuleResult',result).valid).toBe(true);
 });
 it('requires actual clonal inputs and produces a valid combined graph with clinical links',async()=>{
  const profile=await fixture('MutationProfile');expect(clonalReadiness({profile}).ready).toBe(false);
  const evidence=await fixture('ClinicalEvidence');evidence.molecularProfile.mutationIds=[profile.mutations[0].mutationId];evidence.therapyIds=['CIViC:therapy:1'];evidence.publicationIds=['PMID:1'];
  const graph=combinedGraph({profile,analysisId:'analysis:test',dependencyArtifacts:{clinicalEvidence:{data:[evidence],provenance:{sources:[]}}}});
  expect(validateContract('KnowledgeGraph',graph).valid).toBe(true);expect(graph.nodes.some(n=>n.type==='Drug')).toBe(true);expect(graph.edges.some(e=>e.relationship==='CITES')).toBe(true);
 });
 it('consolidates authoritative worker artifacts with explicit skipped modules and validates reuse identity',async()=>{
  const h=await analysisHarness(db),run=await h.service.create(h.profileId,{modules:['annotations','prediction']});await new AnalysisWorker(h.service).drain();
  const report=await consolidate(h.service,run.analysisId);expect(validateContract('AnalysisResult',report).valid).toBe(true);expect(report.annotations.status).toBe('COMPLETED');expect(report.prediction.status).toBe('SKIPPED');expect(report.status).toBe('PARTIALLY_COMPLETED');
  const projected=projectArtifact(report.annotations,'analysis:child');expect(projected.analysisId).toBe('analysis:child');expect(report.annotations.analysisId).toBe(run.analysisId);
 });
});
