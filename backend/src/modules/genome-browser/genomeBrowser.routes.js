import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { buildGenomeBrowserTracks } from './genomeBrowser.service.js';

const tracksRequestSchema = z.object({
  sampleId: z.string().min(1),
  genomeBuild: z.enum(['GRCh38', 'GRCh37']).default('GRCh38'),
  annotatedMutations: z.array(z.record(z.string(), z.any())).default([]),
});

export function createGenomeBrowserRouter() {
  const router = Router();

  router.post('/tracks', (req, res, next) => {
    const parsed = tracksRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const err = new Error('Invalid genome-browser tracks request payload');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(err);
    }

    const result = buildGenomeBrowserTracks(parsed.data);
    return sendSuccess(req, res, result, 200);
  });

  return router;
}
