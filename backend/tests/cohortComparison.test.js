import {describe,it,expect} from 'vitest';
import {ModuleRegistry,resolvePlan} from '../src/modules/analysis/registry.js';
import {validateContract} from '../src/contracts/validator.js';
import {registerCohortAdapter} from '../src/modules/cohorts/cohortAdapter.js';
import {buildCohortComparison,extractProfileGenes,summarizeCohortDataset} from '../src/modules/cohorts/cohortComparison.js';

const manifest={
 datasetId:'synthetic-cohort',
 version:'v1',
 source:'cBioPortal',
 sourceVersion:'SYNTHETIC',
 sourceUrl:'https://example.org/study',
 retrievedAt:'2026-12-18T10:00:00.000Z',
 coverage:{scope:'complete_input'},
 files:{'samples.ndjson':{records:5}},
};
const samples=[
 {sampleId:'sample-1',groupId:'patient-1',cancerType:'Lung',genes:['EGFR','TP53'],split:'train'},
 {sampleId:'sample-1b',groupId:'patient-1',cancerType:'Lung',genes:['EGFR'],split:'dev'},
 {sampleId:'sample-2',groupId:'patient-2',cancerType:'Lung',genes:['TP53'],split:'train'},
 {sampleId:'sample-3',groupId:'patient-3',cancerType:'Breast',genes:['PIK3CA'],split:'train'},
 {sampleId:'sample-4',groupId:'patient-4',cancerType:'Lung',genes:['EGFR'],split:'held_out'},
];
const profile={
 sampleMetadata:[{sampleId:'sample-input'}],
 mutations:[
  {mutationId:'mutation-1',gene:'egfr'},
  {mutationId:'mutation-2',gene:null},
 ],
};

function fakeStore(datasets=[{manifest,samples}]){
 return {
  async list(){return datasets.map(dataset=>dataset.manifest);},
  async *rows(_kind,datasetId,version){
   const dataset=datasets.find(item=>item.manifest.datasetId===datasetId&&item.manifest.version===version);
   for(const sample of dataset?.samples??[])yield sample;
  },
 };
}

describe('cohort profile comparison',()=>{
 it('deduplicates patients, excludes held-out records, and reports descriptive gene prevalence',()=>{
  const summary=extractProfileGenes(profile);
  const dataset=summarizeCohortDataset({manifest,samples},new Set(summary.genes));
  const lung=dataset.cancerGroups.find(group=>group.cancerType==='Lung');

  expect(dataset.eligiblePatientCount).toBe(3);
  expect(dataset.excludedHeldOutPatientCount).toBe(1);
  expect(lung.patientCount).toBe(2);
  expect(lung.meanJaccard).toBeCloseTo(0.25);
  expect(lung.genePrevalence.find(item=>item.gene==='EGFR')).toMatchObject({
   carrierCount:1,
   denominator:2,
   prevalence:0.5,
  });
  expect(lung.genePrevalence.find(item=>item.gene==='EGFR').confidenceInterval95.lower).toBeLessThan(0.5);
  expect(lung.genePrevalence.find(item=>item.gene==='EGFR').confidenceInterval95.upper).toBeGreaterThan(0.5);
 });

 it('uses annotation gene symbols when upload rows have none and rejects Ensembl IDs as symbols',()=>{
  const summary=extractProfileGenes({
   sampleMetadata:[{sampleId:'sample-input'}],
   mutations:[{mutationId:'mutation-1',gene:null}],
  },[{mutationId:'mutation-1',geneIdentifiers:['ENSG00000000001','TP53']}]);
  expect(summary.genes).toEqual(['TP53']);
  expect(summary.unmappedVariantCount).toBe(0);
 });

 it('emits a canonical result with provenance and no patient-level identifiers',async()=>{
  const registry=registerCohortAdapter(new ModuleRegistry(),{store:fakeStore()});
  const entry=registry.get('cohortComparison');
  const result=await entry.handler({
   analysisId:'analysis:synthetic',
   moduleId:'cohortComparison',
   configuration:{},
   profile,
   dependencyArtifacts:{},
   signal:new globalThis.AbortController().signal,
  });

  expect(validateContract('ModuleResult',result).valid).toBe(true);
  expect(result.data.metric).toBe('MEAN_JACCARD_OVER_RECORDED_MUTATED_GENES');
  expect(result.data.warnings.some(warning=>warning.code==='NOT_DIAGNOSTIC')).toBe(true);
  expect(JSON.stringify(result.data)).not.toContain('patient-1');
  expect(result.data.datasets[0].cancerGroups[0].genePrevalence[0]).toHaveProperty('confidenceInterval95');
 });

 it('uses annotation as a prerequisite only when the profile lacks complete gene coverage',()=>{
  const registry=registerCohortAdapter(new ModuleRegistry(),{store:fakeStore()});
  const withoutGenes=resolvePlan(registry,['cohortComparison']);
  const withGenes=resolvePlan(registry,['cohortComparison'],{hasGenes:true});

  expect(withoutGenes.modules.map(item=>item.moduleId)).toEqual(['annotations','cohortComparison']);
  expect(withGenes.modules.map(item=>item.moduleId)).toEqual(['cohortComparison']);
 });

 it('reports missing cohort resources as unavailable instead of an empty successful comparison',async()=>{
  const registry=registerCohortAdapter(new ModuleRegistry(),{store:fakeStore([])});
  const readiness=await registry.get('cohortComparison').readiness({profile,configuration:{}});
  expect(readiness).toMatchObject({ready:false,reason:'MISSING_REFERENCE_RESOURCE'});
 });

 it('excludes small held-out-only groups and produces no cohort diagnosis',()=>{
  const profileSummary=extractProfileGenes(profile);
  const dataset=summarizeCohortDataset({manifest,samples:samples.filter(row=>row.split==='held_out')},new Set(profileSummary.genes));
  expect(dataset.cancerGroups).toEqual([]);
  expect(buildCohortComparison({profileSummary,datasets:[dataset]}).comparisons).toEqual([]);
 });
});
