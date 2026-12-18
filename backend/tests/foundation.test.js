import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { validateEnv } from '../src/config/env.js';
import { contractNames, validateContract } from '../src/contracts/validator.js';
const directory = new URL('../../contracts/fixtures/', import.meta.url);
const fixture = file => JSON.parse(readFileSync(new URL(file, directory), 'utf8'));

describe('environment', () => {
  it('validates config and defaults without requiring Python services', () => {
    const env = validateEnv({ MONGODB_URI: 'mongodb://localhost/synthetic' });
    expect(env.PORT).toBe(5000); expect(env.ML_REQUEST_TIMEOUT_MS).toBe(120000);
  });
  it.each([{ PORT: 'bad' }, { NODE_ENV: 'invalid' }, { ML_REQUEST_TIMEOUT_MS: 0 }, { SIGNATURE_ML_SERVICE_URL: 'file:///tmp' }])('rejects invalid values %o', extra => {
    expect(() => validateEnv({ MONGODB_URI: 'mongodb://localhost/synthetic', ...extra })).toThrow('Invalid environment');
  });
  it('rejects missing URI and never prints credentials', () => {
    expect(() => validateEnv({})).toThrow('MONGODB_URI');
    expect(() => validateEnv({ MONGODB_URI: 'secret-password' })).toThrow('Invalid environment configuration: MONGODB_URI.');
  });
});
describe('application', () => {
  it('healthy v1 envelope and request identifier', async () => {
    const res = await request(createApp({ databaseState: () => 1 })).get('/api/v1/health').set('X-Request-ID', 'synthetic-request');
    expect(res.status).toBe(200); expect(res.body.data.database).toBe('connected');
    expect(res.body.requestId).toBe('synthetic-request'); expect(res.headers['x-request-id']).toBe('synthetic-request');
    expect(Number.isFinite(Date.parse(res.body.data.timestamp))).toBe(true);
  });
  it('preserves legacy health fields and reports unavailable database', async () => {
    const res = await request(createApp({ databaseState: () => 0 })).get('/api/health');
    expect(res.status).toBe(503); expect(res.body.database).toBe('disconnected'); expect(res.body.data.database).toBe('disconnected');
  });
  it('returns standard 404 errors with safe generated request IDs', async () => {
    const res = await request(createApp()).get('/missing').set('X-Request-ID', 'not valid!');
    expect(res.status).toBe(404); expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Route not found', details: [] });
    expect(res.body.requestId).toMatch(/^[a-f0-9-]{36}$/);
  });
  it('does not leak malformed JSON content', async () => {
    const res = await request(createApp()).post('/missing').set('Content-Type', 'application/json').send('{"secret":');
    expect(res.status).toBe(400); expect(res.body.success).toBe(false); expect(res.body.error.code).toBe('VALIDATION_ERROR'); expect(JSON.stringify(res.body)).not.toContain('secret');
  });
  it('limits request body size', async () => {
    const res = await request(createApp()).post('/missing').send({ value: 'x'.repeat(1024 * 1024) });
    expect(res.status).toBe(413);
  });
  it('never exposes raw exception messages or stacks', async () => {
    const app = createApp({ databaseState: () => { throw new Error('sensitive-genomic-record'); } });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error', details: [] });
    expect(JSON.stringify(res.body)).not.toContain('sensitive-genomic-record');
    expect(res.body.error.stack).toBeUndefined();
  });
});
describe('contracts', () => {
  it('compiles all canonical contracts', () => expect(contractNames.length).toBeGreaterThanOrEqual(20));
  const manifest = fixture('manifest.json');
  it.each(manifest)('$file conforms to expected validity $valid', entry => {
    const result = validateContract(entry.schema, fixture(entry.file));
    expect(result.valid, JSON.stringify(result.errors)).toBe(entry.valid);
  });
  it('accepts null and zero as distinct unknown and measured VAF', () => {
    const mutation = fixture('NormalizedMutation.valid.json');
    for (const vaf of [null, 0]) expect(validateContract('NormalizedMutation', { ...mutation, vaf }).valid).toBe(true);
    delete mutation.vaf; expect(validateContract('NormalizedMutation', mutation).valid).toBe(false);
  });
  it('rejects invalid status and partial claims', () => {
    const result = fixture('AnalysisResult.valid.json');
    expect(validateContract('AnalysisResult', { ...result, status: 'SUCCESS' }).valid).toBe(false);
    expect(validateContract('AnalysisResult', { ...result, status: 'PARTIALLY_COMPLETED' }).valid).toBe(false);
  });
  it('rejects cyclic clones without constraining overlapping prevalence sums', () => {
    const result = fixture('ClonalResult.valid.json');
    expect(validateContract('ClonalResult', result).valid).toBe(true);
    result.clones[0].parentCloneId = result.clones[1].cloneId;
    expect(validateContract('ClonalResult', result).valid).toBe(false);
  });
});
