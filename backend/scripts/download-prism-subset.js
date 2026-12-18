import 'dotenv/config';
import {parseArgs} from 'node:util';
import {Readable} from 'node:stream';
import {parse} from 'csv-parse';
import {ReferenceStore} from '../src/modules/reference-data/store.js';
import {importDrugDataset} from '../src/modules/drugs/importer.js';
const curves='https://ndownloader.figshare.com/files/20237739',cells='https://ndownloader.figshare.com/files/20237769';
async function csvResponse(url,signal){const response=await globalThis.fetch(url,{signal});if(!response.ok)throw new Error(`Public PRISM download failed: HTTP ${response.status}`);const input=Readable.fromWeb(response.body),parser=parse({columns:true,bom:true,skip_empty_lines:true,max_record_size:1048576});input.on('error',error=>{if(!parser.destroyed)parser.destroy(error);});parser.on('error',()=>{});parser.once('close',()=>input.destroy());return input.pipe(parser);}
try{
 const {values}=parseArgs({options:{limit:{type:'string',default:'1000'},dataset:{type:'string',default:'prism-secondary-19q4'},version:{type:'string'}}});
 const limit=Number(values.limit);if(!Number.isInteger(limit)||limit<1||limit>100000)throw new Error('Subset limit must be 1 to 100000 rows.');
 const controller=new globalThis.AbortController(),timer=setTimeout(()=>controller.abort(),120000);
 try{
  const info=new Map(),metadata=await csvResponse(cells,controller.signal);for await(const row of metadata){if(info.size>10000)throw new Error('Unexpected cell-line metadata size');if(row.depmap_id)info.set(row.depmap_id,row);}
  const source=await csvResponse(curves,controller.signal);
  async function *rows(){try{for await(const row of source){yield {...row,primary_tissue:info.get(row.depmap_id)?.primary_tissue??null};}}finally{source.destroy();controller.abort();}}
  const manifest=await importDrugDataset(new ReferenceStore(),{source:'PRISM',datasetId:values.dataset,version:values.version||`19q4-prefix-${limit}`,sourceVersion:'PRISM Repurposing 19Q4; Figshare curve file 20237739',sourceUrl:curves,licenseUrl:'https://depmap.org/portal/terms/',rows:rows(),limit,coverage:{scope:'bounded_subset',description:`At most the first ${limit} source rows; tissue joined by exact DepMap ID from Figshare file 20237769.`}});
  console.log(JSON.stringify(manifest,null,2));
 }finally{clearTimeout(timer);controller.abort();}
}catch(error){console.error(error.name==='ZodError'?'Unexpected PRISM schema.':error.message);process.exitCode=1;}
