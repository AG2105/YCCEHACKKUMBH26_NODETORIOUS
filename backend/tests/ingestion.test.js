import {fileURLToPath} from 'node:url';
import { Buffer } from 'node:buffer';
import { describe,it,expect } from 'vitest';
import { readFile,mkdtemp,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import request from './helpers/authenticatedApp.js';
import {createTestApp as createApp} from './helpers/authenticatedApp.js';
import {normalizeMutationFile,inspectMutationFile,parseCopyNumberFile} from '../src/modules/ingestion/ingestion.service.js';
import {calculateVaf} from '../src/modules/ingestion/normalization/vaf.calculator.js';
import {clonalReadiness} from '../src/modules/analysis/scientificAdapters.js';
import {validateContract} from '../src/contracts/validator.js';
const dir=new URL('./fixtures/ingestion/',import.meta.url);
const input=name=>({name,path:fileURLToPath(new URL(name,dir))});
const clonalExamples=new URL('../../examples/clonal-inputs/',import.meta.url);
const clonalInput=name=>({name,path:fileURLToPath(new URL(name,clonalExamples))});
const normalize=(name,options={})=>normalizeMutationFile(input(name),options);
describe('mutation ingestion',()=>{
 it.each(['standard.maf','reordered.maf','minimal.maf'])('normalizes %s',async name=>{const r=await normalize(name,{genomeBuild:'hg38'});expect(r.profile.mutations[0].vaf).toBe(name==='minimal.maf'?null:0.2);expect(validateContract('MutationProfile',r.profile).valid).toBe(true);});
 it('recovers bad rows and unresolved MAF indels',async()=>{for(const name of ['malformed.maf','indels.maf']){const r=await normalize(name);expect(r.quality.rejectedRows).toBe(1);expect(r.quality.acceptedRows).toBe(1);}});
 it('uses explicit somatic file markers for MED-03 provenance', async () => {
  const maf=await readFile(new URL('standard.maf',dir),'utf8');
  const marked=maf.trimEnd().split(/\r?\n/).map(line=>line.startsWith('#')
   ?line:`${line}\t${line.startsWith('Hugo_Symbol\t')?'Mutation_Status':'Somatic'}`).join('\n');
  const result=await normalizeMutationFile({name:'marked.maf',buffer:Buffer.from(marked)});
  expect(result.profile.sampleMetadata[0].metadata.med03).toMatchObject({somaticOnly:true,provenance:expect.stringContaining('Mutation_Status')});
  expect((await normalize('standard.maf')).profile.sampleMetadata[0].metadata.med03).toBeUndefined();
  const vcf=await readFile(new URL('standard.vcf',dir),'utf8');
  const markedVcf=vcf.trimEnd().split(/\r?\n/).map(line=>{
   if(line.startsWith('#CHROM'))return `##INFO=<ID=SOMATIC,Number=0,Type=Flag,Description="Somatic">\n${line}`;
   if(line.startsWith('#'))return line;
   const fields=line.split('\t');
   fields[7]='SOMATIC';
   return fields.join('\t');
  }).join('\n');
  const flagged=await normalizeMutationFile({name:'marked.vcf',buffer:Buffer.from(markedVcf)});
  expect(flagged.profile.sampleMetadata[0].metadata.med03).toMatchObject({somaticOnly:true,provenance:expect.stringContaining('INFO/SOMATIC')});
 });
 it('deduplicates stable variants and retains sources',async()=>{const r=await normalize('duplicates.maf');expect(r.profile.mutations).toHaveLength(1);expect(r.provenance).toHaveLength(2);expect(r.quality.duplicateRecords).toBe(1);expect(r.profile.mutations[0].mutationId).toBe((await normalize('standard.maf')).profile.mutations[0].mutationId);});
 it('detects fields and sample IDs',async()=>{const r=await inspectMutationFile(input('multi-sample.vcf'));expect(r.sampleIds).toHaveLength(2);expect(r.processingOptions.explicitSelectionRequired).toBe(true);});
 it('requires multi-sample selection and isolates read counts',async()=>{await expect(normalize('multi-sample.vcf')).rejects.toThrow('explicit tumour');const r=await normalize('multi-sample.vcf',{selectedSample:'SYNTHETIC_N'});expect(r.profile.mutations[0].vaf).toBe(0);});
 it('builds a joint-ready canonical profile from explicitly selected samples',async()=>{
  const r=await normalize('multi-sample.vcf',{
   selectedSamples:['SYNTHETIC_T','SYNTHETIC_N'],
   caseId:'case:joint',
   metadataBySample:{
    SYNTHETIC_T:{tumourPurity:.8},
    SYNTHETIC_N:{tumourPurity:.6},
   },
   copyNumberInput:input('multi-sample-segments.csv'),
  });
  expect(r.profile.sampleMetadata.map(s=>s.sampleId)).toEqual(['SYNTHETIC_T','SYNTHETIC_N']);
  expect(r.profile.mutations).toHaveLength(2);
  expect(r.profile.mutations.map(m=>[m.sampleId,m.vaf,m.totalCopyNumber])).toEqual([
   ['SYNTHETIC_T',.2,3],['SYNTHETIC_N',0,2],
  ]);
  expect(r.readiness.clonalEvolution.status).toBe('INPUT_READY');
  expect(validateContract('MutationProfile',r.profile).valid).toBe(true);
 });
 it('expands alleles with correct depths',async()=>{const r=await normalize('multi-allelic.vcf');expect(r.profile.mutations.map(m=>m.vaf)).toEqual([0.2,0.3]);expect(r.quality.acceptedRows).toBe(1);expect(r.quality.expandedAlleles).toBe(2);});
 it('compressed and uncompressed mutation identities agree',async()=>{const a=await normalize('standard.vcf'),b=await normalize('standard.vcf.gz');expect(a.profile.mutations[0].mutationId).toBe(b.profile.mutations[0].mutationId);});
 it('preserves unknown depth and VAF',async()=>{const r=await normalize('missing-depth.vcf');expect(r.profile.mutations[0].vaf).toBeNull();expect(r.readiness.clonalEvolution.status).toBe('BLOCKED');});
 it('handles structural variants explicitly',async()=>{const r=await normalize('structural.vcf');expect(r.quality.unsupportedAlleles).toBe(1);});
 it('accepts anchored indels with unresolved reference warning',async()=>{const r=await normalize('indels.vcf');expect(r.profile.mutations.map(m=>m.variantType)).toEqual(['SBS','INS','DEL']);expect(r.provenance[1].referenceNormalization).toBe('UNRESOLVED_LEFT_ALIGNMENT');});
 it.each(['empty.maf','unsupported.maf','malformed.vcf.gz','conflicting.vcf'])('rejects %s',async name=>{await expect(normalize(name)).rejects.toThrow();});
 it('rejects explicit assembly conflicts',async()=>{await expect(normalize('standard.vcf',{genomeBuild:'hg19'})).rejects.toThrow('Conflicting');});
 it('maps copy numbers without inventing diploid values',async()=>{const r=await normalize('standard.vcf',{copyNumberInput:input('segments.csv')});expect(r.profile.mutations[0].totalCopyNumber).toBe(3);});
 it('loads the synthetic clonal bundle with all required profile inputs',async()=>{const metadata=JSON.parse(await readFile(new URL('synthetic_clonal_metadata.json',clonalExamples),'utf8'));const result=await normalizeMutationFile(clonalInput('synthetic_tumor.maf'),{genomeBuild:'GRCh38',copyNumberInput:clonalInput('synthetic_copy_number.tsv'),metadata});expect(result.readiness.clonalEvolution.status).toBe('INPUT_READY');expect(clonalReadiness({profile:result.profile}).ready).toBe(true);});
 it.each(['overlap.csv','invalid.csv'])('rejects ambiguous/invalid CN %s',async name=>{await expect(parseCopyNumberFile(input(name),{selectedSample:'SYNTHETIC_T',genomeBuild:'hg38'})).rejects.toThrow();});
 it('rejects wrong sample and invalid purity',async()=>{await expect(normalize('standard.vcf',{metadata:{tumourPurity:2}})).rejects.toThrow();await expect(normalize('standard.vcf',{selectedSample:'absent'})).rejects.toThrow();});
 it('enforces byte, decompression, record and output limits',async()=>{await expect(normalize('standard.vcf',{limits:{fileBytes:1}})).rejects.toThrow();await expect(normalize('standard.vcf.gz',{limits:{decompressedBytes:10}})).rejects.toThrow();await expect(normalize('duplicates.maf',{limits:{records:1}})).rejects.toThrow();await expect(normalize('standard.vcf',{limits:{outputBytes:1}})).rejects.toThrow();});
 it('rejects gzip bombs',async()=>{await expect(normalizeMutationFile({name:'x.vcf.gz',buffer:gzipSync('x'.repeat(100000))},{limits:{decompressedBytes:100}})).rejects.toThrow();});
 it('VAF handles zero, multi-allelic denominators, missing and conflicts',()=>{expect(calculateVaf({reference:10,alternate:0}).vaf).toBe(0);expect(calculateVaf({alternate:2,alleleDepths:[5,2,3],biallelic:false}).vaf).toBe(0.2);expect(calculateVaf({alternate:0,depth:0}).vaf).toBeNull();expect(calculateVaf({reference:8,alternate:2,reported:0.8}).inconsistent).toBe(true);expect(()=>calculateVaf({alternate:-1})).toThrow();});
});
describe('multipart API',()=>{
 it('normalizes and cleans temporary files after success and error',async()=>{const root=await mkdtemp(join(tmpdir(),'ingestion-test-'));try{const app=createApp({ingestion:{tempRoot:root}});const data=await readFile(new URL('standard.vcf',dir));for(const name of ['standard.vcf','wrong.exe']){const r=await request(app).post('/api/v1/ingestion/normalize').attach('file',data,name);expect(r.status).toBe(name.endsWith('vcf')?200:422);expect(r.body.requestId).toBeTruthy();expect(await readdir(root)).toEqual([]);}}finally{await rm(root,{recursive:true,force:true});}});
 it('accepts explicit multi-sample selection and per-sample metadata',async()=>{
  const app=createApp();
  const response=await request(app).post('/api/v1/ingestion/normalize')
   .field('options',JSON.stringify({
    selectedSamples:['SYNTHETIC_T','SYNTHETIC_N'],
    metadataBySample:{SYNTHETIC_T:{tumourPurity:.8},SYNTHETIC_N:{tumourPurity:.6}},
   }))
   .attach('file',await readFile(new URL('multi-sample.vcf',dir)),'multi-sample.vcf')
   .attach('copyNumber',await readFile(new URL('multi-sample-segments.csv',dir)),'segments.csv');
  expect(response.status).toBe(200);
  expect(response.body.data.profile.sampleMetadata.map(sample=>sample.sampleId))
   .toEqual(['SYNTHETIC_T','SYNTHETIC_N']);
 });
 it('returns errors for malformed multipart/options/missing file',async()=>{const app=createApp();expect((await request(app).post('/api/v1/ingestion/inspect')).status).toBe(422);const r=await request(app).post('/api/v1/ingestion/normalize').field('options','{').attach('file',await readFile(new URL('standard.vcf',dir)),'x.vcf');expect(r.status).toBe(400);expect(r.body.success).toBe(false);});
 it('inspects files without database access',async()=>{const r=await request(createApp()).post('/api/v1/ingestion/inspect').attach('file',await readFile(new URL('standard.maf',dir)),'x.maf');expect(r.status).toBe(200);expect(r.body.data.format).toBe('MAF');});
});

describe('additional safety and semantics',()=>{
 it('does not treat population INFO AF as tumour VAF',async()=>{const text=(await readFile(new URL('missing-depth.vcf',dir),'utf8')).replace('\tPASS\t.\t','\tPASS\tAF=0.7\t');const r=await normalizeMutationFile({name:'x.vcf',buffer:Buffer.from(text)});expect(r.profile.mutations[0].vaf).toBeNull();});
 it('rejects per-allele cardinality errors without losing good rows',async()=>{const text=await readFile(new URL('standard.vcf',dir),'utf8');const r=await normalizeMutationFile({name:'x.vcf',buffer:Buffer.from(text+'1\t20\t.\tC\tT,G\t.\tPASS\t.\tAD\t1,2\n')});expect(r.quality.rejectedRows).toBe(1);});
 it('does not fabricate bases for unanchored MAF indels',async()=>{const text=(await readFile(new URL('standard.maf',dir),'utf8')).replace('\tC\tT\t','\t-\tAT\t');await expect(normalizeMutationFile({name:'x.maf',buffer:Buffer.from(text)})).rejects.toMatchObject({details:expect.arrayContaining([expect.objectContaining({path:expect.stringContaining('line:')})])});});
 it('bounds expanded alleles and diagnostic examples',async()=>{await expect(normalize('multi-allelic.vcf',{limits:{records:1}})).rejects.toThrow('Expanded allele');});
 it('cleans files after service failure and multipart limits',async()=>{const root=await mkdtemp(join(tmpdir(),'ingestion-failure-'));try{const app=createApp({ingestion:{tempRoot:root,limits:{fileBytes:1000}}});for(const [name,data] of [['broken.vcf',Buffer.from('broken')],['large.vcf',Buffer.alloc(2000)]]){const r=await request(app).post('/api/v1/ingestion/normalize').attach('file',data,name);expect(r.body.success).toBe(false);expect(await readdir(root)).toEqual([]);}}finally{await rm(root,{recursive:true,force:true});}});
});
