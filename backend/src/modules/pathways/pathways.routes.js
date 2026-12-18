import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { PathwaysService } from './pathways.service.js';

const subnetworkRequestSchema = z.object({
  genes: z.array(z.string().min(1).max(40)).min(1).max(25),
  minScore: z.number().int().min(0).max(1000).default(700),
  expandNeighbors: z.boolean().default(true),
});

export function createPathwaysRouter({ pathwaysService = new PathwaysService() } = {}) {
  const router = Router();

  router.post('/subnetwork', async (req, res, next) => {
    try {
      const parsed = subnetworkRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const err = new Error('Invalid subnetwork request payload');
        err.status = 400;
        err.code = 'VALIDATION_ERROR';
        err.details = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return next(err);
      }

      const data = await pathwaysService.getSubnetworkForGenes(parsed.data.genes, {
        minScore: parsed.data.minScore,
        expandNeighbors: parsed.data.expandNeighbors,
      });
      return sendSuccess(req, res, data, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/manifest', (req, res) => {
    return sendSuccess(req, res, pathwaysService.getManifest(), 200);
  });

  router.get('/genes/:geneSymbol', async (req, res, next) => {
    try {
      const minScore = req.query.minScore != null ? Number(req.query.minScore) : 700;
      const data = await pathwaysService.getGenePathways(req.params.geneSymbol, {
        minScore: Number.isFinite(minScore) ? minScore : 700,
      });
      return sendSuccess(req, res, data, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:pathwayId', async (req, res, next) => {
    try {
      const data = await pathwaysService.getPathwayDetails(req.params.pathwayId);
      return sendSuccess(req, res, data, 200);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
