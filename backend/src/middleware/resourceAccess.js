import { persistenceModels } from '../models/persistence.js';
import { analysisModels } from '../models/analysis.js';
import { assertInput } from '../modules/profiles/persistence.errors.js';
export function resourceAccess(models=persistenceModels(), runs=analysisModels(models.Case.db)) {
 return async (req,_res,next)=>{
  const match=req.path.match(/^\/(cases|profiles|analyses)\/([^/]+)/);
  if(!match)return next();
  const [,kind,raw]=match,id=decodeURIComponent(raw);
  let caseId=id;
  if(kind!=='cases') {
   const row=await (kind==='profiles'?models.MutationProfile:runs.AnalysisRun).findOne({[kind==='profiles'?'profileId':'analysisId']:id}).select({caseId:1}).lean();
   assertInput(row,'Resource not found',404,'NOT_FOUND');caseId=row.caseId;
  }
  assertInput(await models.Case.exists({caseId,ownerId:req.user.userId}),'Resource not found',404,'NOT_FOUND');
  next();
 };
}
