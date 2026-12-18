import { MlClient } from './ml.js';
import { Buffer } from 'node:buffer';
import { validateContract } from '../contracts/validator.js';
import { ExecutionFailure } from '../modules/analysis/state.js';

const routes = {
  clonality: ['/clonality/infer', 'ProfileAnalysisRequest', 'ClonalResult'],
  phylogeny: ['/phylogeny/reconstruct', 'ClonalRequest', 'ClonalResult'],
  resistance: ['/resistance/forecast', 'ResistanceRequest', 'ResistanceResult'],
  simulation: ['/simulation/run', 'SimulationRequest', 'SimulationResult'],
};

export function createClonalClient({
  baseUrl = process.env.CLONAL_ML_SERVICE_URL ?? 'http://127.0.0.1:8002',
  timeoutMs = Number(process.env.ML_REQUEST_TIMEOUT_MS ?? 120000),
  maxBytes = 8 * 1024 * 1024, fetchImpl = globalThis.fetch,
} = {}) {
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || url.search || url.hash || url.pathname !== '/'
      || !Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Invalid clonal client configuration');
  }
  const handshake = new MlClient(baseUrl, {
    fetchImpl, expectedService:'clonal-ml', expectedVersion:'0.1.0', timeoutMs,
  });
  return {
    health: options => handshake.health(options),
    async call(operation, payload, { signal, requestId } = {}) {
      const route = routes[operation];
      if (!route || !validateContract(route[1], payload).valid) {
        throw new ExecutionFailure('VALIDATION_ERROR', false);
      }
      const timer = globalThis.AbortSignal.timeout(timeoutMs);
      const combined = signal ? globalThis.AbortSignal.any([signal, timer]) : timer;
      try {
        const response = await fetchImpl(new URL(route[0], url), {
          method: 'POST', headers: {
            'Content-Type': 'application/json',
            'X-Request-ID': /^[A-Za-z0-9_-]{1,64}$/.test(requestId ?? '') ? requestId : 'clonal-adapter',
          }, body: JSON.stringify(payload), signal: combined,
        });
        if (!response.body) throw new ExecutionFailure('VALIDATION_ERROR', false);
        const reader = response.body.getReader();
        const chunks = [];
        let size = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) throw new ExecutionFailure('MODULE_FAILED', false);
            chunks.push(Buffer.from(value));
          }
        } finally { await reader.cancel().catch(() => {}); }
        let result;
        try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { throw new ExecutionFailure('VALIDATION_ERROR', false); }
        if (!response.ok) {
          const valid = validateContract('ServiceError', result).valid;
          throw new ExecutionFailure(
            valid && response.status === 503 ? 'SERVICE_UNAVAILABLE'
              : response.status === 422 ? 'VALIDATION_ERROR' : 'MODULE_FAILED',
            valid && response.status === 503,
          );
        }
        if (!validateContract(route[2], result).valid || result.analysisId !== payload.analysisId) {
          throw new ExecutionFailure('VALIDATION_ERROR', false);
        }
        return result;
      } catch (error) {
        if (error instanceof ExecutionFailure) throw error;
        if (signal?.aborted) throw new ExecutionFailure('CANCELLED', false);
        if (timer.aborted) throw new ExecutionFailure('TIMEOUT', true);
        throw new ExecutionFailure('SERVICE_UNAVAILABLE', true);
      }
    },
  };
}
