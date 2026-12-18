import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { EnsemblVepClient } from '../../integrations/ensembl/vepClient.js';
import { annotateMutationProfile } from './annotations.service.js';

const mutationInputSchema = z.object({
  mutationId: z.string().min(1),
  gene: z.string().nullable().optional(),
  chromosome: z.string().min(1),
  position: z.number().int().positive(),
  referenceAllele: z.string().min(1),
  alternateAllele: z.string().min(1),
  genomeBuild: z.enum(['GRCh38', 'GRCh37']).optional(),
  consequence: z.string().nullable().optional(),
  proteinChange: z.string().nullable().optional(),
});

const profileRequestSchema = z.object({
  sampleId: z.string().min(1),
  genomeBuild: z.enum(['GRCh38', 'GRCh37']).default('GRCh38'),
  mutations: z.array(mutationInputSchema),
});

export function createAnnotationsRouter({ vepClient = new EnsemblVepClient() } = {}) {
  const router = Router();

  router.post('/annotate', async (req, res, next) => {
    try {
      const parsed = profileRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const err = new Error('Invalid mutation profile payload');
        err.status = 400;
        err.code = 'VALIDATION_ERROR';
        err.details = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return next(err);
      }

      const result = await annotateMutationProfile(parsed.data, { vepClient });
      return sendSuccess(req, res, result, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/cache/stats', (req, res) => {
    return sendSuccess(req, res, vepClient.getCacheStats(), 200);
  });

  return router;
}
