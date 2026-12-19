import { getRuntime } from '../backend/src/serverless/runtime.js';

export default async function handler(req, res) {
  try {
    const { app } = await getRuntime();
    return app(req, res);
  } catch {
    return res.status(503).json({ success: false, error: {
      code: 'SERVICE_UNAVAILABLE', message: 'Service initialization failed. Check deployment configuration.',
    } });
  }
}
