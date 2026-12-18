import { withLiteratureSummaries } from './literature.summary.js';
import { Router } from 'express';
import { z } from 'zod';
import { createLiteratureService } from './literature.service.js';
import { clinicalReportStore } from '../evidence/evidence.reports.js';
import { assertInput } from '../profiles/persistence.errors.js';
import { sendSuccess } from '../../utils/responses.js';

export function literatureRoutes(service, { literature = createLiteratureService() } = {}) {
  const router = Router();
  const saved = () => service.models.AnalysisRun.db.collection('analysis_literature_reports');
  const pending = new Set();
  router.get('/analyses/:analysisId/literature', async (req, res) => {
    await service.get(req.params.analysisId);
    const report = await saved().findOne({ _id: req.params.analysisId });
    assertInput(report, 'No saved PubMed search. Search PubMed to retrieve additional research.', 404, 'NOT_FOUND');
    sendSuccess(req, res, withLiteratureSummaries(report.report));
  });
  router.post('/analyses/:analysisId/literature', async (req, res) => {
    z.object({}).strict().parse(req.body ?? {});
    const run = await service.get(req.params.analysisId);
    assertInput(!pending.has(run.analysisId), 'A PubMed search is already running for this analysis.', 409, 'SERVICE_UNAVAILABLE');
    pending.add(run.analysisId);
    const controller = new globalThis.AbortController();
    const close = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', close);
    try {
      const profile = await service.profiles.getCanonicalMutationProfile(run.profileId);
      let clinical = null;
      try { clinical = await clinicalReportStore(service.models.AnalysisRun.db).read(run.analysisId); }
      catch (error) { if (error.code !== 'NOT_FOUND') throw error; }
      // The case is authoritative for disease context, including runs without a clinical report.
      const record = await service.persistence.Case.findOne({ caseId: run.caseId }).select({ cancerType: 1 }).lean();
      const report = withLiteratureSummaries(await literature.lookup(profile, { ...clinical, cancerType: record?.cancerType || clinical?.cancerType || null }, { signal: controller.signal }));
      controller.signal.throwIfAborted();
      if (!['unavailable', 'not_searchable'].includes(report.status)) {
        await saved().replaceOne({ _id: run.analysisId }, { _id: run.analysisId, report }, { upsert: true });
      }
      sendSuccess(req, res, report);
    } finally { pending.delete(run.analysisId); res.off('close', close); }
  });
  return router;
}
