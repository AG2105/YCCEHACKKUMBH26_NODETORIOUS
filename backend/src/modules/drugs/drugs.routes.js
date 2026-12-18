import {Router} from 'express';
import {z} from 'zod';
import {ReferenceStore} from '../reference-data/store.js';
import {pageSchema,measurementSchema,drugSchema,manifestSchema,idSchema,versionSchema} from '../reference-data/contracts.js';
import {sendSuccess} from '../../utils/responses.js';
export function createDrugsRouter({store=new ReferenceStore()}={}){
 const router=Router();
 router.get('/contracts',(req,res)=>sendSuccess(req,res,{measurement:z.toJSONSchema(measurementSchema),drug:z.toJSONSchema(drugSchema),manifest:z.toJSONSchema(manifestSchema)}));
 router.get('/datasets',async(req,res)=>sendSuccess(req,res,{items:await store.list('drugs')}));
 router.get('/datasets/:datasetId/:version',async(req,res)=>sendSuccess(req,res,await store.manifest('drugs',idSchema.parse(req.params.datasetId),versionSchema.parse(req.params.version))));
 router.get('/datasets/:datasetId/:version/drugs',async(req,res)=>{
  const q=pageSchema.extend({search:z.string().trim().max(100).default('')}).strict().parse(req.query);
  const result=await store.query('drugs',req.params.datasetId,req.params.version,'drugs.ndjson',{...q,filter:r=>`${r.drugId} ${r.name} ${r.targetNames.join(' ')}`.toLowerCase().includes(q.search.toLowerCase())});sendSuccess(req,res,result);
 });
 router.get('/datasets/:datasetId/:version/measurements',async(req,res)=>{
  const q=pageSchema.extend({drugId:z.string().max(200).optional(),cellLineId:z.string().max(200).optional(),cancerType:z.string().max(200).optional(),metric:measurementSchema.shape.metric.optional()}).strict().parse(req.query);
  const result=await store.query('drugs',req.params.datasetId,req.params.version,'measurements.ndjson',{...q,filter:r=>['drugId','cellLineId','cancerType','metric'].every(k=>q[k]===undefined||r[k]===q[k])});sendSuccess(req,res,result);
 });
 return router;
}
