import {randomUUID} from 'node:crypto';
import {analysisModels} from '../../models/analysis.js';
import {caseIdSchema,createCaseSchema,updateCaseSchema,caseQuerySchema} from './cases.validation.js';
import {assertInput} from '../profiles/persistence.errors.js';
export const publicCase=c=>({caseId:c.caseId,displayLabel:c.displayLabel,cancerType:c.cancerType,researchNotes:c.researchNotes,status:c.status,createdAt:c.createdAt,updatedAt:c.updatedAt});
export function caseService(models,ownerId=undefined){
 const {Case,MutationProfile}=models;
 async function getRecord(id){caseIdSchema.parse(id);const c=await Case.findOne({caseId:id,...(ownerId?{ownerId}:{})}).lean();assertInput(c,'Case not found',404,'NOT_FOUND');return c;}
 return {
  getRecord,
  async createCase(input){return publicCase(await Case.create({caseId:`case:${randomUUID()}`,...createCaseSchema.parse(input),ownerId:ownerId??null}));},
  async getCase(id){const c=await getRecord(id);return {...publicCase(c),profileCount:await MutationProfile.countDocuments({caseId:id,status:'READY'})};},
  async listCases(input={}){const q=caseQuerySchema.parse(input),filter={status:q.status,...(ownerId?{ownerId}:{})};if(q.cancerType)filter.cancerType=q.cancerType;const field=q.sort.replace('-',''),direction=q.sort.startsWith('-')?-1:1;const [items,total]=await Promise.all([Case.find(filter).sort({[field]:direction,caseId:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),Case.countDocuments(filter)]);return {items:items.map(publicCase),pagination:{page:q.page,limit:q.limit,total}};},
  async updateCase(id,input){caseIdSchema.parse(id);const update=updateCaseSchema.parse(input);const c=await Case.findOneAndUpdate({caseId:id},{$set:update},{returnDocument:'after',runValidators:true}).lean();assertInput(c,'Case not found',404,'NOT_FOUND');return publicCase(c);},
  async archiveCase(id){caseIdSchema.parse(id);const token=randomUUID();const c=await Case.findOneAndUpdate({caseId:id,importLease:null},{$set:{importLease:{token,acquiredAt:new Date()}}},{returnDocument:'after'}).lean();if(!c){await getRecord(id);assertInput(false,'Case has an active import; retry archival after it finishes',409,'SERVICE_UNAVAILABLE');}try{const active=await analysisModels(Case.db).AnalysisRun.countDocuments({caseId:id,status:{$in:['QUEUED','RUNNING']}});assertInput(active===0,'Case has active analyses; cancel or finish them before archival',409,'SERVICE_UNAVAILABLE');const archived=await Case.findOneAndUpdate({caseId:id,'importLease.token':token},{$set:{status:'ARCHIVED'}},{returnDocument:'after'}).lean();return publicCase(archived);}finally{await Case.updateOne({caseId:id,'importLease.token':token},{$set:{importLease:null}});}},
 };
}
