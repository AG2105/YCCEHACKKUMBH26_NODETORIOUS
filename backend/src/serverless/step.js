import { AnalysisWorker } from '../modules/analysis/worker.js';
import { analysisIdSchema } from '../modules/analysis/analysis.service.js';
import { terminal } from '../modules/analysis/config.js';

export class AnalysisPending extends Error {}

export async function runAnalysisStep(service, message) {
  const { analysisId } = message ?? {};
  if (!analysisIdSchema.safeParse(analysisId).success) return;
  await service.recoverExpired();
  const current = await service.get(analysisId);
  if (terminal(current.status)) return;
  const worker = new AnalysisWorker(service);
  const run = await worker.claim(analysisId);
  if (!run) throw new AnalysisPending('Analysis already has an active lease.');
  await worker.execute(run, { maxGroups: 1 });
  const next = await service.get(analysisId);
  // The same durable message advances the next module on redelivery.
  if (!terminal(next.status)) throw new AnalysisPending('Analysis has more modules.');
}
