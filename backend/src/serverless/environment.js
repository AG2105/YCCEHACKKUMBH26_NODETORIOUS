export function configureServerlessEnvironment(env = process.env) {
  if (env.VERCEL !== '1') return;
  if (!env.VERCEL_URL) throw new Error('VERCEL_URL is required.');
  if (!env.ML_SERVICE_TOKEN || env.ML_SERVICE_TOKEN.length < 32) {
    throw new Error('ML_SERVICE_TOKEN must contain at least 32 characters.');
  }
  const origin = `https://${env.VERCEL_URL}`;
  env.SIGNATURE_ML_SERVICE_URL ??= `${origin}/internal/scientific`;
  env.CLONAL_ML_SERVICE_URL ??= `${origin}/internal/clonal`;
  env.ANALYSIS_QUEUE_NAMESPACE ??= 'vercel';
  // One module per invocation, leaving time for validation and durable writes.
  env.ANALYSIS_MODULE_CONCURRENCY = '1';
  env.ANALYSIS_MODULE_MAX_ATTEMPTS = '1';
  env.ANALYSIS_MODULE_TIMEOUT_MS = '180000';
  env.ANALYSIS_PROFILE_MAX_BYTES = '4000000';
}
