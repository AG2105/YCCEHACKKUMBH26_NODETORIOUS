import { handleNodeCallback } from '@vercel/queue';
import { getRuntime } from './runtime.js';
import { runAnalysisStep, AnalysisPending } from './step.js';

export default handleNodeCallback(async message => {
  const { service } = await getRuntime();
  await runAnalysisStep(service, message);
}, {
  visibilityTimeoutSeconds: 300,
  retry: error => error instanceof AnalysisPending ? { afterSeconds: 1 } : { afterSeconds: 30 },
});
