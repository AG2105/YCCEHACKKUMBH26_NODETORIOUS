export function mlUrl(base, path) {
  return new URL(`${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`);
}

export function mlHeaders() {
  return {
    ...(process.env.ML_SERVICE_TOKEN ? { 'X-ML-Service-Token': process.env.ML_SERVICE_TOKEN } : {}),
    ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}),
  };
}
