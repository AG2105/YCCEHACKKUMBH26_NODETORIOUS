import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { configureServerlessEnvironment } from '../backend/src/serverless/environment.js';
import { mlUrl, mlHeaders } from '../backend/src/clients/ml.transport.js';

test('deployment URLs preserve ML prefixes, nested API paths and preview isolation', async () => {
  const env = { VERCEL: '1', VERCEL_URL: 'preview.example.vercel.app', ML_SERVICE_TOKEN: 'x'.repeat(32) };
  configureServerlessEnvironment(env);
  assert.equal(mlUrl(env.SIGNATURE_ML_SERVICE_URL, '/api/v1/signatures/analyze').href,
    'https://preview.example.vercel.app/internal/scientific/api/v1/signatures/analyze');
  assert.equal(mlUrl(env.CLONAL_ML_SERVICE_URL, '/health').href,
    'https://preview.example.vercel.app/internal/clonal/health');
  assert.equal(env.ANALYSIS_MODULE_CONCURRENCY, '1');
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));
  const fallback = config.rewrites.at(-1).source;
  const matchesFallback = path => new RegExp(`^${fallback}$`).test(path);
  assert.equal(matchesFallback('/cases/case-1/analyses/analysis-1'), true);
  assert.equal(matchesFallback('/api/v1/missing'), false);
  assert.equal(matchesFallback('/internal/clonal/health'), false);
  assert.equal(matchesFallback('/assets/missing.js'), false);
});

test('serverless initialization fails closed without the internal service token', () => {
  assert.throws(() => configureServerlessEnvironment({ VERCEL: '1', VERCEL_URL: 'preview.vercel.app' }),
    /ML_SERVICE_TOKEN/);
  const local = {};
  configureServerlessEnvironment(local);
  assert.deepEqual(local, {});
  assert.deepEqual(mlHeaders(), {});
});
