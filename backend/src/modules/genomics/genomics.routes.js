import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { buildBiologicalKnowledgeGraph } from './knowledgeGraph.service.js';

const knowledgeGraphRequestSchema = z.object({
  sampleId: z.string().min(1),
  annotatedMutations: z.array(z.record(z.string(), z.any())).default([]),
  pathwayNetwork: z.record(z.string(), z.any()).nullable().optional(),
  proteins: z.array(z.record(z.string(), z.any())).default([]),
});

export function createGenomicsRouter() {
  const router = Router();

  router.post('/knowledge-graph', (req, res, next) => {
    const parsed = knowledgeGraphRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const err = new Error('Invalid knowledge-graph request payload');
      err.status = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(err);
    }

    const graph = buildBiologicalKnowledgeGraph(parsed.data);
    return sendSuccess(req, res, graph, 200);
  });

  return router;
}
