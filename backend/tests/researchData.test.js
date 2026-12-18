import {beforeAll,afterAll,describe,it,expect,vi} from 'vitest';
import {mkdtemp,rm,appendFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import express from 'express';
import request from 'supertest';
import {ReferenceStore} from '../src/modules/reference-data/store.js';
import {normalizeDrugRow,importDrugDataset,tableRows} from '../src/modules/drugs/importer.js';
import {buildCohortRecords,buildFeatureExport,splitFor,clinicalOutcomes,importCohortDataset} from '../src/modules/cohorts/cohorts.importer.js';
import {createDrugsRouter} from '../src/modules/drugs/drugs.routes.js';
import {createCohortsRouter} from '../src/modules/cohorts/cohorts.routes.js';
import {CbioPortalClient} from '../src/integrations/cbioportal/cbioportal.client.js';
let root,store;
const gdsc={COSMIC_ID:'123',CELL_LINE_NAME:'SYNTHETIC',DRUG_ID:'7',DRUG_NAME:'Synthetic drug',PUTATIVE_TARGET:'EGFR',TCGA_DESC:'LUAD',LN_IC50:'-2',AUC:'0',MIN_CONC:'0.01',MAX_CONC:'10'};
const configuration={source:'GDSC2',datasetId:'gdsc-synthetic',version:'v1',sourceVersion:'SYNTHETIC-TEST',sourceUrl:'https://example.org/source',licenseUrl:'https://example.org/terms'};
beforeAll(async()=>{root=await mkdtemp(join(tmpdir(),'research-data-test-'));store=new ReferenceStore({root});});
afterAll(async()=>{await rm(root,{recursive:true,force:true});});
function cohortInput(){return {study:{studyId:'synthetic',referenceGenome:'GRCh38',name:'Synthetic cohort',publicStudy:true},profile:{molecularProfileId:'synthetic_mutations'},samples:[{studyId:'synthetic',sampleId:'S1',patientId:'P1',sequenced:true},{studyId:'synthetic',sampleId:'S2',patientId:'P1',sequenced:true},{studyId:'synthetic',sampleId:'S3',patientId:'P2',sequenced:true}],mutations:[{studyId:'synthetic',molecularProfileId:'synthetic_mutations',sampleId:'S1',entrezGeneId:7157,gene:{hugoGeneSymbol:'TP53'},chr:'17',startPosition:100,referenceAllele:'C',variantAllele:'T'}],sampleClinical:[{sampleId:'S1',clinicalAttributeId:'CANCER_TYPE',value:'Synthetic cancer'}],patientClinical:[{patientId:'P1',clinicalAttributeId:'OS_MONTHS',value:'10'},{patientId:'P1',clinicalAttributeId:'OS_STATUS',value:'0:LIVING'}]};}
describe('drug measurements and immutable references',()=>{
 it('preserves negative log IC50, measured zero AUC and source identifiers',()=>{
  const r=normalizeDrugRow(gdsc,{...configuration,rowNumber:1});expect(r.measurements.map(m=>m.value)).toEqual([-2,0]);expect(r.measurements[0].unit).toBe('ln(micromolar)');expect(r.measurements[0].drugId).toBe('GDSC2:drug:7');expect(r.measurements[0]).not.toHaveProperty('resistanceScore');
 });
 it('rejects invalid values without zero filling, and preserves PRISM source context',()=>{
  const r=normalizeDrugRow({...gdsc,LN_IC50:'not-a-number',AUC:'NA'},{...configuration,rowNumber:2});expect(r.measurements).toEqual([]);expect(r.issues).toContain('INVALID_LN_IC50');
  const prism=normalizeDrugRow({broad_id:'BRD-1',depmap_id:'ACH-1',name:'Drug',auc:'1.2','disease.area':'drug indication'}, {...configuration,source:'PRISM',rowNumber:1});expect(prism.measurements[0].value).toBe(1.2);expect(prism.measurements[0].cancerType).toBeNull();expect(prism.measurements[0].warnings.join(' ')).toContain('without clipping');
 });
 it('writes versioned source manifests and refuses overwrites',async()=>{
  const manifest=await importDrugDataset(store,{...configuration,rows:[gdsc,{...gdsc,LN_IC50:'',AUC:'NA'}]});expect(manifest.statistics.measurements).toBe(2);expect(manifest.statistics.rejectedRows).toBe(1);expect(manifest.files['measurements.ndjson'].records).toBe(2);
  await expect(importDrugDataset(store,{...configuration,rows:[gdsc]})).rejects.toThrow('already exists');
  const data=await store.query('drugs','gdsc-synthetic','v1','measurements.ndjson',{filter:r=>r.metric==='AUC'});expect(data.items[0].value).toBe(0);
 });
 it('detects modified files and prevents path traversal',async()=>{
  await importDrugDataset(store,{...configuration,datasetId:'tamper',rows:[gdsc]});await appendFile(join(root,'drugs/generated/tamper/v1/measurements.ndjson'),'{}\n');await expect(store.query('drugs','tamper','v1','measurements.ndjson')).rejects.toThrow('integrity');expect(()=>store.directory('drugs','../outside','v1')).toThrow();
 });
 it('streams CSV fields with quoted names',async()=>{
  const path=join(root,'input.csv');await writeFile(path,'DRUG_ID,DRUG_NAME\n7,"Synthetic, compound"\n');const rows=[];for await(const row of tableRows(path))rows.push(row);expect(rows[0].DRUG_NAME).toBe('Synthetic, compound');
 });
 it('reads numeric XLSX assay fields without losing zero or log-scale values',async()=>{
  const rows=[];for await(const row of tableRows(fileURLToPath(new URL('./fixtures/drug-measurements.xlsx',import.meta.url))))rows.push(row);
  expect(rows).toEqual([{DRUG_ID:7,LN_IC50:-2.5,AUC:0}]);
  expect(normalizeDrugRow({...gdsc,...rows[0]},{...configuration,rowNumber:1}).measurements.map(m=>m.value)).toEqual([-2.5,0]);
 });
});
describe('cohort alignment and split hygiene',()=>{
 it('keeps patient samples together and unknown outcomes null',()=>{
  const rows=buildCohortRecords(cohortInput());expect(rows[0].split).toBe(rows[1].split);expect(rows[0].outcomes).toEqual({overallSurvivalMonths:10,overallSurvivalEvent:false});expect(rows[2].outcomes.overallSurvivalEvent).toBeNull();expect(splitFor(rows[0].groupId,'med03-v1')).toBe(rows[0].split);expect(clinicalOutcomes({OS_MONTHS:'NA',OS_STATUS:'UNKNOWN'})).toEqual({overallSurvivalMonths:null,overallSurvivalEvent:null});
 });
 it('fits the vocabulary on train only and counts unseen held-out genes',()=>{
  const rows=buildCohortRecords(cohortInput());rows[0].split='train';rows[0].genes=['TP53'];rows[1].split='held_out';rows[1].genes=['BRAF'];rows[2].split='dev';rows[2].genes=[];
  const features=buildFeatureExport(rows);expect(features.vocabulary).toEqual(['TP53']);expect(features.rows[1].mutatedGeneIndices).toEqual([]);expect(features.rows[1].unseenGeneCount).toBe(1);
 });
 it('rejects unexpected sample/profile mutation references',()=>{const input=cohortInput();input.mutations[0].sampleId='different';expect(()=>buildCohortRecords(input)).toThrow('unexpected');});
 it('publishes aligned features and an immutable split manifest',async()=>{
  const input=cohortInput();const client={study:async()=>input.study,profiles:async()=>[{...input.profile,studyId:'synthetic',molecularAlterationType:'MUTATION_EXTENDED'}],samples:async()=>input.samples,mutations:async()=>input.mutations,clinical:async(_study,type)=>type==='SAMPLE'?input.sampleClinical:input.patientClinical};
  const manifest=await importCohortDataset(store,{client,studyId:'synthetic',datasetId:'synthetic-cohort',version:'v1',sourceVersion:'SYNTHETIC',sampleLimit:3});expect(manifest.statistics.samples).toBe(3);expect(manifest.files['splits.ndjson'].records).toBe(1);expect(manifest.metadata.featureVocabulary).toBe('TRAIN_SPLIT_ONLY');
 });
});
describe('reference APIs and cBioPortal transport',()=>{
 const app=()=>{const a=express();a.use(express.json());a.use((req,_res,next)=>{req.id='synthetic';next();});a.use('/drugs',createDrugsRouter({store}));a.use('/cohorts',createCohortsRouter({store,client:{studies:async()=>[]}}));a.use((err,_req,res,_next)=>res.status(err.status||400).json({error:err.message}));return a;};
 it('returns searchable drug metadata and filtered measurements',async()=>{
  expect((await request(app()).get('/drugs/datasets/gdsc-synthetic/v1/drugs?search=EGFR')).body.data.items).toHaveLength(1);const r=await request(app()).get('/drugs/datasets/gdsc-synthetic/v1/measurements?metric=AUC');expect(r.body.data.items[0].value).toBe(0);expect((await request(app()).get('/drugs/contracts')).status).toBe(200);
 });
 it('excludes held-out samples from similarity retrieval',async()=>{
  const rows=buildCohortRecords(cohortInput());rows[0].split='held_out';rows[0].genes=['TP53'];rows[1].split='train';rows[1].genes=['TP53'];
  const manifest=await store.manifest('cohorts','synthetic-cohort','v1');const metadata={...manifest};delete metadata.files;
  await store.publish('cohorts','similarity-test','v1',{files:{'samples.ndjson':rows},metadata});
  const r=await request(app()).post('/cohorts/datasets/similarity-test/v1/similar').send({genes:['TP53']});expect(r.body.data.items).toHaveLength(1);expect(r.body.data.items[0].split).toBe('train');expect(r.body.data.excludedSplit).toBe('held_out');
 });
 it('paginates source records and rejects private studies',async()=>{
  const fetchImpl=vi.fn().mockResolvedValueOnce(new globalThis.Response(JSON.stringify([{sampleId:'S1'}]))).mockResolvedValueOnce(new globalThis.Response('[]'));
  const client=new CbioPortalClient({fetchImpl,pageSize:1});expect(await client.samples('synthetic')).toEqual([{sampleId:'S1'}]);expect(fetchImpl.mock.calls[1][0].searchParams.get('pageNumber')).toBe('1');
  const privateClient=new CbioPortalClient({fetchImpl:async()=>new globalThis.Response('{"publicStudy":false}')});await expect(privateClient.study('private')).rejects.toMatchObject({code:'PUBLIC_STUDY_REQUIRED'});
 });
});
