export const ANALYSIS_TOPIC = 'helixa-analysis';

export async function dispatchAnalysis(run) {
  if (process.env.VERCEL !== '1' || run.status !== 'QUEUED') return;
  const { send } = await import('@vercel/queue');
  try {
    await send(ANALYSIS_TOPIC, { analysisId: run.analysisId }, {
      idempotencyKey: run.analysisId, retentionSeconds: 604800,
    });
  } catch {
    const error = new Error('Analysis saved but dispatch failed. Submit the same request again to dispatch it.');
    error.status = 503;
    error.code = 'SERVICE_UNAVAILABLE';
    throw error;
  }
}
