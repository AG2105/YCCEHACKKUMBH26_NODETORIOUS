import 'dotenv/config';
import {parseArgs} from 'node:util';
import {ReferenceStore} from '../src/modules/reference-data/store.js';
import {importDrugDataset} from '../src/modules/drugs/importer.js';
try{
 const {values}=parseArgs({options:{input:{type:'string'},source:{type:'string'},dataset:{type:'string'},version:{type:'string'},'source-version':{type:'string'},'source-url':{type:'string'},'license-url':{type:'string'},limit:{type:'string'},metric:{type:'string'},unit:{type:'string'},'value-column':{type:'string'}}});
 if(!values.input)throw new Error('Supply --input with a downloaded CSV, TSV or XLSX file.');
 const manifest=await importDrugDataset(new ReferenceStore(),{path:values.input,source:values.source,datasetId:values.dataset,version:values.version,sourceVersion:values['source-version'],sourceUrl:values['source-url'],licenseUrl:values['license-url'],...(values.limit?{limit:Number(values.limit)}:{}),...(values.metric?{prismMetric:values.metric}:{}),...(values.unit?{prismUnit:values.unit}:{}),...(values['value-column']?{prismValueColumn:values['value-column']}:{})});
 console.log(JSON.stringify(manifest,null,2));
}catch(error){console.error(error.name==='ZodError'?'Invalid import configuration or record schema.':error.message);process.exitCode=1;}
