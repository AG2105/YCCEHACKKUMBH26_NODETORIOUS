import 'dotenv/config';
import {parseArgs} from 'node:util';
import {ReferenceStore} from '../src/modules/reference-data/store.js';
import {importCohortDataset} from '../src/modules/cohorts/cohorts.importer.js';
try{
 const {values}=parseArgs({options:{study:{type:'string'},profile:{type:'string'},dataset:{type:'string'},version:{type:'string'},'source-version':{type:'string'},'license-url':{type:'string'},'sample-limit':{type:'string',default:'100'},seed:{type:'string',default:'med03-v1'}}});
 if(!values.study)throw new Error('Supply --study with an explicitly selected public cBioPortal study ID.');
 const manifest=await importCohortDataset(new ReferenceStore(),{studyId:values.study,molecularProfileId:values.profile,datasetId:values.dataset,version:values.version,sourceVersion:values['source-version'],sampleLimit:Number(values['sample-limit']),seed:values.seed,...(values['license-url']?{licenseUrl:values['license-url']}:{})});
 console.log(JSON.stringify(manifest,null,2));
}catch(error){console.error(error.name==='ZodError'?'Invalid cohort configuration or source record schema.':error.message);process.exitCode=1;}
