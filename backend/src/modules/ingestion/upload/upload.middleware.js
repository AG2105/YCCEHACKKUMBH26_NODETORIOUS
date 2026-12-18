import multer from 'multer';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ingestionLimits } from '../ingestion.constants.js';
import { IngestionError } from '../ingestion.errors.js';
export function uploadMiddleware(options = {}) {
  return async (req,res,next) => {
    const directory=await mkdtemp(join(options.tempRoot??tmpdir(),'oncology-ingestion-'));
    let cleaning;
    req.cleanupUpload=()=>cleaning??=rm(directory,{recursive:true,force:true});
    res.once('close',()=>{void req.cleanupUpload();});
    const limits={...ingestionLimits(),...options.limits};
    const upload=multer({storage:multer.diskStorage({destination:directory,filename:(_req,_file,callback)=>callback(null,randomUUID())}),limits:{fileSize:limits.fileBytes,files:2,fields:3,fieldSize:65536,parts:5},fileFilter:(_req,file,callback)=>callback(/\.(maf(?:\.gz)?|vcf|vcf\.gz|csv|tsv)$/i.test(file.originalname)?null:new IngestionError('Unsupported file extension'),true)}).fields([{name:'file',maxCount:1},{name:'copyNumber',maxCount:1}]);
    upload(req,res,async error=>{if(error){await req.cleanupUpload();return next(error instanceof IngestionError?error:new IngestionError('Malformed upload or upload limit exceeded',400));}next();});
  };
}
