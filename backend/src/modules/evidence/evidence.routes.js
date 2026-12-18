import { Router } from 'express';
import { z } from 'zod';
import { lookupRequestSchema, lookupResponseSchema } from './evidence.schema.js';
import { EvidenceRepository } from './evidence.repository.js';
import { createEvidenceService } from './evidence.service.js';
import { sendSuccess } from '../../utils/responses.js';

export function createEvidenceRouter({ service } = {}) {
  const router = Router();
  let servicePromise;
  const getService = () => {
    if (service) return Promise.resolve(service);
    servicePromise ??= EvidenceRepository.fromEnvironment().then(createEvidenceService).catch(() => {
      servicePromise = undefined;
      const error = new Error('Clinical evidence configuration could not be loaded. Check CIViC configuration and snapshot format.');
      error.status = 503;
      throw error;
    });
    return servicePromise;
  };

  router.get('/contracts', (req, res) => {
    sendSuccess(req, res, {
      schemaVersion: '1.0.0',
      input: z.toJSONSchema(lookupRequestSchema, { io: 'input' }),
      output: z.toJSONSchema(lookupResponseSchema),
    });
  });

  router.post('/lookup', async (req, res) => {
    const parsed = lookupRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, requestId: req.id, error: {
        code: 'INVALID_EVIDENCE_REQUEST', message: 'Invalid clinical evidence request.',
        details: parsed.error.issues.map(({ path }) => ({ path: path.join('.'), message: 'Invalid value' })),
      } });
    }
    const response = await (await getService()).lookup(parsed.data);
    sendSuccess(req, res, response, response.status === 'unavailable' ? 503 : 200);
  });
  return router;
}
