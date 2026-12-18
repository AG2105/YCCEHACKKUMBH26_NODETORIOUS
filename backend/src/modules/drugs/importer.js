import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {parse} from 'csv-parse';
import {readSheet} from 'read-excel-file/node';
import {createHash} from 'node:crypto';
import {measurementSchema,drugSchema,idSchema,versionSchema} from '../reference-data/contracts.js';
import {assertInput} from '../profiles/persistence.errors.js';
const missing=v=>v==null||['','NA','N/A','NAN','NULL'].includes(String(v).trim().toUpperCase());
const text=v=>missing(v)?null:String(v).trim();
export function finiteNumber(value){if(missing(value))return null;const n=typeof value==='number'?value:Number(String(value).trim());return Number.isFinite(n)?n:null;}
const field=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k.trim().replace(/^\uFEFF/,''),v]));
function cell(value){if(value&&typeof value==='object'){if('result'in value)return value.result;if(value.richText)return value.richText.map(v=>v.text).join('');return value.text??null;}return value;}
export async function *tableRows(path){
 const info=await stat(path);assertInput(info.size<=1073741824,'Drug input exceeds 1 GiB');
 if(/\.xlsx$/i.test(path)){
  assertInput(info.size<=67108864,'XLSX inputs above 64 MiB must be exported as CSV for streaming import');
  const values=await readSheet(path);const headers=values.shift()?.map(v=>text(cell(v)))??[];
  for(const cells of values){const record={};headers.forEach((name,i)=>{if(name)record[name]=cell(cells[i]);});yield field(record);}
 }else{
  const parser=createReadStream(path).pipe(parse({columns:true,bom:true,delimiter:/\.tsv$/i.test(path)?'\t':',',skip_empty_lines:true,max_record_size:1048576}));for await(const row of parser)yield field(row);
 }
}
export function normalizeDrugRow(raw,{source,datasetId,version,sourceUrl,rowNumber,prismMetric='AUC',prismUnit='dimensionless',prismValueColumn='auc'}){
 const row=field(raw),isPrism=source==='PRISM';
 if(isPrism&&String(row.passed_str_profiling).toUpperCase()==='FALSE')return {measurements:[],drug:null,issues:['FAILED_CELL_LINE_AUTHENTICATION']};
 const drugId=text(row[isPrism?'broad_id':'DRUG_ID']);
 const cellId=text(row[isPrism?'depmap_id':'COSMIC_ID'])??(!isPrism?text(row.SANGER_MODEL_ID):null);
 const drugName=text(row[isPrism?'name':'DRUG_NAME']);
 if(!drugId||!cellId||!drugName)return {measurements:[],drug:null,issues:['MISSING_DRUG_OR_CELL_IDENTIFIER']};
 const namespacedDrug=`${source}:drug:${drugId}`,namespacedCell=`${source}:cell-line:${cellId}`;
 const target=text(row[isPrism?'target':'PUTATIVE_TARGET']);
 const drug=drugSchema.parse({drugId:namespacedDrug,sourceDrugId:drugId,name:drugName,targetNames:target?target.split(/[;,]/).map(s=>s.trim()).filter(Boolean):[],originalTargetAnnotation:target,source,measurementCount:0});
 const sourceIdentifiers={};for(const key of ['COSMIC_ID','SANGER_MODEL_ID','depmap_id','broad_id','screen_id','DATASET_VERSION','NLME_RESULT_ID','IC50_RESULTS_ID','ccle_name'])if(text(row[key]))sourceIdentifiers[key]=text(row[key]);
 const min=finiteNumber(row.MIN_CONC_MICROMOLAR??row.MIN_CONC),max=finiteNumber(row.MAX_CONC_MICROMOLAR??row.MAX_CONC);
 const candidates=isPrism?[[prismMetric,row[prismValueColumn],prismUnit]]:[['LN_IC50',row.LN_IC50,'ln(micromolar)'],['AUC',row.AUC,'dimensionless']];
 const measurements=[],issues=[];
 for(const [metric,rawValue,unit] of candidates){
  if(missing(rawValue))continue;const value=finiteNumber(rawValue);
  if(value===null||(['AUC','IC50'].includes(metric)&&value<0)){issues.push(`INVALID_${metric}`);continue;}
  if(min!==null&&min<0||max!==null&&max<0||min!==null&&max!==null&&min>max){issues.push('INVALID_CONCENTRATION_RANGE');continue;}
  const sourceRecordId=text(row.IC50_RESULTS_ID??row.NLME_RESULT_ID??row.screen_id);
  measurements.push(measurementSchema.parse({schemaVersion:'1.0.0',measurementId:`measurement:${createHash('sha256').update(JSON.stringify([datasetId,version,rowNumber,metric,row])).digest('hex')}`,
   drugId:namespacedDrug,cellLineId:namespacedCell,cellLineName:text(row[isPrism?'ccle_name':'CELL_LINE_NAME']),cancerType:isPrism?text(row.primary_disease??row.primary_tissue):text(row.TCGA_DESC),sourceIdentifiers,metric,value,unit,
   experimentalContext:'CELL_LINE',responseDirection:'LOWER_VALUE_MORE_INHIBITION',concentrationMinMicromolar:min,concentrationMaxMicromolar:max,sourceRow:rowNumber,sourceRecordId,datasetId,datasetVersion:version,sourceUrl,
   warnings:['Experimental cell-line measurement; not a clinical patient response.',...(metric==='LN_IC50'?['Log-scale IC50 retained without exponentiation.']:[]),...(metric==='AUC'&&value>1?['Source fitted AUC exceeds one; preserved without clipping or probability interpretation.']:[])],
  }));
 }
 if(!measurements.length&&!issues.length)issues.push('MISSING_MEASUREMENT');return {measurements,drug,issues};
}
export async function importDrugDataset(store,{source,datasetId,version,sourceVersion,sourceUrl,licenseUrl,rows,path,coverage={scope:'complete_input',description:'All records from the supplied input file.'},prismMetric='AUC',prismUnit='dimensionless',prismValueColumn='auc',limit=10000000,retrievedAt=new Date().toISOString()}){
 idSchema.parse(datasetId);versionSchema.parse(version);assertInput(['GDSC1','GDSC2','PRISM'].includes(source),'Unsupported drug source');assertInput(Number.isInteger(limit)&&limit>=1&&limit<=10000000,'Import row limit must be 1 to 10000000');
 assertInput(sourceVersion&&sourceUrl&&licenseUrl,'Source version, source URL and license URL are required');
 assertInput(['AUC','IC50','LOG_FOLD_CHANGE'].includes(prismMetric),'Unsupported PRISM metric');if(prismMetric==='IC50')assertInput(['micromolar','nanomolar','molar'].includes(prismUnit),'IC50 requires an explicit concentration unit');
 const drugs=new Map(),statistics={inputRows:0,measurements:0,rejectedRows:0,issueCounts:{},metrics:{},cellLines:0};const cells=new Set();const diagnostics=[];
 const inputHash=createHash('sha256');let truncated=false;
 async function *measurements(){for await(const row of rows??tableRows(path)){
  if(statistics.inputRows>=limit){truncated=true;break;}statistics.inputRows++;inputHash.update(JSON.stringify(row)+'\n');
  const result=normalizeDrugRow(row,{source,datasetId,version,sourceUrl,rowNumber:statistics.inputRows,prismMetric,prismUnit,prismValueColumn});
  for(const code of result.issues){statistics.issueCounts[code]=(statistics.issueCounts[code]??0)+1;if(diagnostics.length<1000)diagnostics.push({row:statistics.inputRows,code});}
  if(!result.measurements.length){statistics.rejectedRows++;continue;}
  const old=drugs.get(result.drug.drugId);if(old){assertInput(old.name===result.drug.name&&old.originalTargetAnnotation===result.drug.originalTargetAnnotation,'Conflicting drug metadata for one source ID');}else drugs.set(result.drug.drugId,result.drug);
  for(const m of result.measurements){drugs.get(m.drugId).measurementCount++;statistics.measurements++;statistics.metrics[m.metric]=(statistics.metrics[m.metric]??0)+1;cells.add(m.cellLineId);yield m;}
 }assertInput(statistics.measurements>0,'No valid drug measurements were imported');statistics.cellLines=cells.size;}
 async function *drugRows(){yield*drugs.values();}
 return store.publish('drugs',datasetId,version,{files:{'measurements.ndjson':measurements(),'drugs.ndjson':drugRows(),'diagnostics.ndjson':(async function*(){yield*diagnostics;})()},metadata:()=>({source,sourceUrl,sourceVersion,licenseUrl,retrievedAt,
  coverage:truncated?{scope:'bounded_subset',description:`First ${statistics.inputRows} source rows only; not the full dataset.`}:coverage,
  statistics,metadata:{inputRecordsSha256:inputHash.digest('hex'),inputChecksumDefinition:'SHA-256 over parsed source rows serialized in original iteration order',prismMetric:source==='PRISM'?prismMetric:null,prismValueColumn:source==='PRISM'?prismValueColumn:null},
  warnings:['Cell-line assays are distinct from patient clinical responses.','No response probability, resistance classification, or clone kill-rate is inferred.','Measurements from different sources, metrics, or units are not pooled.','Drug targets are source annotations, not independently validated target mappings.'],
 })});
}
