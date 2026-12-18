import {Router} from 'express';
import {z} from 'zod';
import {ReferenceStore} from '../reference-data/store.js';
import {pageSchema,cohortSampleSchema,manifestSchema,idSchema,versionSchema} from '../reference-data/contracts.js';
import {CbioPortalClient} from '../../integrations/cbioportal/cbioportal.client.js';
import {sendSuccess} from '../../utils/responses.js';
export function createCohortsRouter({store=new ReferenceStore(),client=new CbioPortalClient()}={}){
 const router=Router();
 router.get('/contracts',(req,res)=>sendSuccess(req,res,{sample:z.toJSONSchema(cohortSampleSchema),manifest:z.toJSONSchema(manifestSchema)}));
 router.get('/studies',async(req,res)=>{const q=pageSchema.extend({search:z.string().max(100).default('')}).strict().parse(req.query);const items=await client.studies(q);sendSuccess(req,res,{items:items.filter(s=>s.publicStudy===true),page:q.page,limit:q.limit,hasNextPage:items.length===q.limit});});
 router.get('/datasets',async(req,res)=>sendSuccess(req,res,{items:await store.list('cohorts')}));
 router.get('/datasets/:datasetId/:version',async(req,res)=>sendSuccess(req,res,await store.manifest('cohorts',idSchema.parse(req.params.datasetId),versionSchema.parse(req.params.version))));
 for(const table of ['samples','features'])router.get(`/datasets/:datasetId/:version/${table}`,async(req,res)=>{
  const q=pageSchema.extend({split:z.enum(['train','dev','held_out']).default('train'),cancerType:z.string().max(200).optional()}).strict().parse(req.query);
  sendSuccess(req,res,await store.query('cohorts',req.params.datasetId,req.params.version,`${table}.ndjson`,{...q,filter:r=>r.split===q.split&&(!q.cancerType||(table==='samples'?r.cancerType:r.label)===q.cancerType)}));
 });
 for(const table of ['vocabulary','splits'])router.get(`/datasets/:datasetId/:version/${table}`,async(req,res)=>sendSuccess(req,res,await store.query('cohorts',req.params.datasetId,req.params.version,`${table}.ndjson`,pageSchema.strict().parse(req.query))));
 router.post('/datasets/:datasetId/:version/similar',async(req,res)=>{
  const body=z.object({genes:z.array(z.string().trim().regex(/^[A-Za-z0-9_.-]+$/).transform(s=>s.toUpperCase())).min(1).max(500),limit:z.number().int().min(1).max(50).default(10)}).strict().parse(req.body);
  const query=new Set(body.genes),best=[];let scanned=0;
  for await(const sample of store.rows('cohorts',req.params.datasetId,req.params.version,'samples.ndjson')){
   if(sample.split==='held_out')continue;scanned++;const sharedGenes=sample.genes.filter(g=>query.has(g));const union=new Set([...query,...sample.genes]).size;
   const score=union?sharedGenes.length/union:0;if(score===0)continue;
   best.push({sampleId:sample.sampleId,studyId:sample.studyId,split:sample.split,cancerType:sample.cancerType,similarity:score,sharedGenes,observedGeneCount:sample.genes.length});best.sort((a,b)=>b.similarity-a.similarity||a.sampleId.localeCompare(b.sampleId));if(best.length>body.limit)best.pop();
  }
  sendSuccess(req,res,{metric:'JACCARD_OBSERVED_MUTATED_GENES',excludedSplit:'held_out',scanned,items:best,warnings:['Gene overlap is a research retrieval score, not a clinical similarity or prognosis estimate.']});
 });
 return router;
}
