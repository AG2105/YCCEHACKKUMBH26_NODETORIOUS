import { z } from 'zod';
import { inspectMutationFile,normalizeMutationFile } from './ingestion.service.js';
import { IngestionError,requireValue } from './ingestion.errors.js';
import { sendSuccess } from '../../utils/responses.js';
const optionsSchema=z.object({selectedSample:z.string().min(1).optional(),genomeBuild:z.string().min(1).optional(),caseId:z.string().min(1).optional(),metadata:z.record(z.string(),z.unknown()).optional()}).strict();
export function ingestionController(action,config={}) {
  return async(req,res,next)=>{
    try{
      requireValue(req.files?.file?.[0],'Multipart field "file" is required');
      let options;
      try{options=optionsSchema.parse(req.body.options?JSON.parse(req.body.options):{});}catch{throw new IngestionError('Invalid options JSON or unsupported option fields',400);}
      const file=req.files.file[0],input={path:file.path,name:file.originalname};
      const cn=req.files.copyNumber?.[0];
      const result=await(action==='inspect'?inspectMutationFile:normalizeMutationFile)(input,{...options,limits:config.limits,copyNumberInput:cn?{path:cn.path,name:cn.originalname}:undefined});
      await req.cleanupUpload();sendSuccess(req,res,result);
    }catch(error){await req.cleanupUpload?.();next(error);}
  };
}
