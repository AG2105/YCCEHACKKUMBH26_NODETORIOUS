import { Buffer } from 'node:buffer';
import {z} from 'zod';
import {ReferenceStore} from '../reference-data/store.js';
import {ExecutionFailure} from '../analysis/state.js';
import {buildCohortComparison,extractProfileGenes,summarizeCohortDataset} from './cohortComparison.js';

const MAX_DATASETS=10;
const MAX_COHORT_RECORDS=20000;
const MAX_RESULT_BYTES=24*1024*1024;

const datasetSelection=z.object({
 datasetId:z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
 version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
}).strict();
const parametersSchema=z.object({
 datasets:z.array(datasetSelection).max(MAX_DATASETS).default([]),
}).strict().superRefine(({datasets},context)=>{
 const keys=datasets.map(selection=>`${selection.datasetId}@${selection.version}`);
 if(new Set(keys).size!==keys.length)context.addIssue({
  code:'custom',
  path:['datasets'],
  message:'Reference dataset selections must be unique',
 });
});

async function selectedManifests(store,configuration={}){
 const available=await store.list('cohorts');
 const requested=configuration.datasets??[];
 if(requested.length){
  return requested.map(selection=>available.find(item=>
   item.datasetId===selection.datasetId&&item.version===selection.version,
  )).filter(Boolean);
 }
 return available;
}

export function registerCohortAdapter(registry,{store=new ReferenceStore()}={}){
 return registry.register('cohortComparison',{
  moduleVersion:'cohort-profile-comparison-1',
  description:'Research-only comparison of observed profile gene symbols with versioned public cohorts',
  hardDependencies:['annotations'],
  optionalDependencies:[],
  parameters:parametersSchema,
  idempotent:true,
  maxAttempts:1,
  timeoutMs:120000,
  readiness:async({profile,configuration})=>{
   if(profile.sampleMetadata.length!==1)return {ready:false,reason:'UNSUPPORTED_CONFIGURATION'};
   const manifests=await selectedManifests(store,configuration);
   const requested=configuration.datasets??[];
   if(requested.length&&manifests.length!==requested.length)return {ready:false,reason:'MISSING_REFERENCE_RESOURCE'};
   if(!manifests.length)return {ready:false,reason:'MISSING_REFERENCE_RESOURCE'};
   if(manifests.length>MAX_DATASETS)return {ready:false,reason:'UNSUPPORTED_CONFIGURATION'};
   const records=manifests.reduce((sum,manifest)=>sum+(manifest.files['samples.ndjson']?.records??0),0);
   if(records>MAX_COHORT_RECORDS)return {ready:false,reason:'UNSUPPORTED_CONFIGURATION'};
   return {ready:true,reason:'MISSING_INPUT_FIELDS'};
  },
  handler:async context=>{
   const startedAt=new Date();
   const manifests=await selectedManifests(store,context.configuration);
   const requested=context.configuration.datasets??[];
   if(requested.length&&manifests.length!==requested.length)throw new ExecutionFailure('MISSING_REFERENCE_RESOURCE');
   if(!manifests.length)throw new ExecutionFailure('MISSING_REFERENCE_RESOURCE');
   if(manifests.length>MAX_DATASETS)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
   const recordCount=manifests.reduce((sum,manifest)=>sum+(manifest.files['samples.ndjson']?.records??0),0);
   if(recordCount>MAX_COHORT_RECORDS)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
   const annotations=context.dependencyArtifacts.annotations?.data??[];
   const profileSummary=extractProfileGenes(context.profile,annotations);
   const profileGenes=new Set(profileSummary.genes);
   const datasets=[];
   for(const manifest of manifests){
    context.signal?.throwIfAborted();
    const samples=[];
    for await(const sample of store.rows('cohorts',manifest.datasetId,manifest.version,'samples.ndjson')){
     context.signal?.throwIfAborted();
     samples.push(sample);
    }
    const summary=summarizeCohortDataset({manifest,samples},profileGenes);
    if(!summary.eligiblePatientCount)continue;
    datasets.push(summary);
    await context.reportProgress?.({
     percentage:Math.round(90*datasets.length/manifests.length),
     stage:'executing',
    });
   }
   if(!datasets.length)throw new ExecutionFailure('MISSING_REFERENCE_RESOURCE');
   const data=buildCohortComparison({profileSummary,datasets});
   if(Buffer.byteLength(JSON.stringify(data))>MAX_RESULT_BYTES)throw new ExecutionFailure('UNSUPPORTED_CONFIGURATION');
   const sources=manifests.filter(manifest=>datasets.some(dataset=>
    dataset.datasetId===manifest.datasetId&&dataset.version===manifest.version,
   )).map(manifest=>({
    database:manifest.source,
    recordId:manifest.datasetId,
    url:manifest.sourceUrl,
    datasetVersion:manifest.version,
    retrievedAt:manifest.retrievedAt,
   }));
   const completedAt=new Date();
   return {
    schemaVersion:'1.0.0',
    analysisId:context.analysisId,
    module:'cohortComparison',
    moduleVersion:'cohort-profile-comparison-1',
    status:'COMPLETED',
    data,
    warnings:data.warnings,
    errors:[],
    startedAt:startedAt.toISOString(),
    completedAt:completedAt.toISOString(),
    durationMs:completedAt.getTime()-startedAt.getTime(),
    provenance:{
     schemaVersion:'1.0.0',
     sources,
     softwareVersion:'cohort-comparison-1',
     notes:[
      'Research-only descriptive comparison; not a cancer diagnosis or clinical prediction.',
      'Only gene symbols recorded in the supplied profile and reference dataset are compared.',
     ],
    },
   };
  },
 });
}
