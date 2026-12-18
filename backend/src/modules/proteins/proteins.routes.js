import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { ProteinsService } from './proteins.service.js';

const mapMutationsSchema = z.object({
  mutations: z.array(
    z.object({
      mutationId: z.string().min(1),
      gene: z.string().nullable().optional(),
      proteinChange: z.string().nullable().optional(),
      proteinPosition: z.number().int().positive().nullable().optional(),
    })
  ),
});

export function createProteinsRouter({ proteinsService = new ProteinsService() } = {}) {
  const router = Router();

  router.post('/map-mutations', async (req, res, next) => {
    try {
      const parsed = mapMutationsSchema.safeParse(req.body);
      if (!parsed.success) {
        const err = new Error('Invalid mutations payload');
        err.status = 400;
        err.code = 'VALIDATION_ERROR';
        err.details = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return next(err);
      }

      const data = await proteinsService.mapMutationsAcrossGenes(parsed.data.mutations);
      return sendSuccess(req, res, data, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:geneSymbol', async (req, res, next) => {
    try {
      const mutations = req.query.proteinChange
        ? [
            {
              mutationId: 'query_mut',
              gene: req.params.geneSymbol,
              proteinChange: String(req.query.proteinChange),
            },
          ]
        : [];
      const data = await proteinsService.getProteinIntelligence(req.params.geneSymbol, mutations);
      return sendSuccess(req, res, data, 200);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
