import { Router } from 'express';
import { z } from 'zod';
import { uploadMiddleware } from './upload/upload.middleware.js';
import { ingestionController } from './ingestion.controller.js';
import { generateSyntheticMutationFile } from './qa/syntheticGenerator.js';
import { sendSuccess } from '../../utils/responses.js';

const qaRequestSchema = z.object({
  format: z.enum(['vcf', 'maf']).default('vcf'),
  mode: z.enum(['valid', 'error']).default('valid'),
  faultType: z.enum(['mixed', 'missing_header', 'invalid_position', 'invalid_vaf', 'same_alleles', 'unsupported_build']).default('mixed'),
  count: z.number().int().min(1).max(500).default(8),
  genomeBuild: z.enum(['GRCh38', 'GRCh37']).default('GRCh38'),
  sampleId: z.string().min(1).max(64).default('SYNTHETIC_QA_01'),
  seed: z.number().int().default(42),
});

export function ingestionRoutes(config={}) {
  const router=Router();
  for(const action of ['inspect','normalize'])router.post(`/${action}`,uploadMiddleware(config),ingestionController(action,config));
  router.post('/generate-qa',(req,res,next)=>{
    const parsed=qaRequestSchema.safeParse(req.body??{});
    if(!parsed.success){
      const err=new Error('Invalid synthetic QA generator payload');
      err.status=400;err.code='VALIDATION_ERROR';
      return next(err);
    }
    const generated=generateSyntheticMutationFile(parsed.data);
    if(req.query.download==='true'){
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      res.setHeader('Content-Disposition',`attachment; filename="${generated.filename}"`);
      return res.status(200).send(generated.content);
    }
    return sendSuccess(req,res,generated,200);
  });
  return router;
}
