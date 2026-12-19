import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { analysisHarness } from './helpers/analysisHarness.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
import { analysisService } from '../src/modules/analysis/analysis.service.js';
import { runAnalysisStep, AnalysisPending } from '../src/serverless/step.js';
import { downloadUpload, readUploadTicket } from '../src/modules/ingestion/upload/blob.js';
import { signJwt, verifyJwt } from '../src/modules/auth/jwt.js';

let db;
beforeAll(async () => { db = await isolatedMongo(); }, 180000);
afterAll(async () => { await db?.close(); });
afterEach(() => vi.unstubAllEnvs());

describe('durable serverless analysis delivery', () => {
  it('resumes dependencies across deliveries and never runs a different queued analysis', async () => {
    const h = await analysisHarness(db, { config: { ANALYSIS_MODULE_CONCURRENCY: 1 } });
    h.registry.entries.get('clinicalEvidence').hardDependencies = ['annotations'];
    const other = await h.service.create(h.profileId, { modules: ['annotations'], independentRerun: true });
    const run = await h.service.create(h.profileId, { modules: ['clinicalEvidence'] });
    await expect(runAnalysisStep(h.service, run)).rejects.toBeInstanceOf(AnalysisPending);
    const paused = await h.service.get(run.analysisId);
    expect(paused.status).toBe('QUEUED');
    expect(paused.lease).toBeNull();
    expect(paused.slots.map(s => s.status)).toEqual(['COMPLETED', 'PENDING']);
    expect((await h.service.get(other.analysisId)).status).toBe('QUEUED');
    await runAnalysisStep(h.service, run);
    expect((await h.service.get(run.analysisId)).status).toBe('COMPLETED');
    await runAnalysisStep(h.service, run);
    expect(await h.service.models.AnalysisModuleRun.countDocuments({ analysisId: run.analysisId })).toBe(2);
    await h.service.cancel(other.analysisId);
  });

  it('does not steal an active lease on duplicate delivery', async () => {
    const h = await analysisHarness(db);
    const run = await h.service.create(h.profileId, { modules: ['annotations'] });
    const worker = new AnalysisWorker(h.service);
    const claimed = await worker.claim(run.analysisId);
    await expect(runAnalysisStep(h.service, run)).rejects.toBeInstanceOf(AnalysisPending);
    expect((await h.service.get(run.analysisId)).lease.token).toBe(claimed.lease.token);
    await worker.execute(claimed);
    await runAnalysisStep(h.service, run);
    expect(await h.service.models.AnalysisModuleRun.countDocuments({ analysisId: run.analysisId })).toBe(1);
  });

  it('preserves published modules when cancelled between deliveries', async () => {
    const h = await analysisHarness(db, { config: { ANALYSIS_MODULE_CONCURRENCY: 1 } });
    const run = await h.service.create(h.profileId, { modules: ['annotations', 'clinicalEvidence'] });
    await expect(runAnalysisStep(h.service, run)).rejects.toBeInstanceOf(AnalysisPending);
    await h.service.cancel(run.analysisId);
    await runAnalysisStep(h.service, run);
    const cancelled = await h.service.get(run.analysisId);
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.slots.map(slot => slot.status)).toEqual(['COMPLETED', 'CANCELLED']);
    expect((await h.service.results(run.analysisId)).items).toHaveLength(1);
  });

  it('recovers an interrupted lease as a visible failure without rerunning computation', async () => {
    const h = await analysisHarness(db);
    const run = await h.service.create(h.profileId, { modules: ['annotations'] });
    await new AnalysisWorker(h.service).claim(run.analysisId);
    await h.service.models.AnalysisRun.updateOne({ analysisId: run.analysisId }, {
      $set: { 'lease.expiresAt': new Date(Date.now() - 1000) },
    });
    await runAnalysisStep(h.service, run);
    expect((await h.service.get(run.analysisId)).requiresRecovery).toBe(true);
    expect(await h.service.models.AnalysisModuleRun.countDocuments({ analysisId: run.analysisId })).toBe(0);
  });

  it('dispatches an existing durable run when publication is retried after an outage', async () => {
    const h = await analysisHarness(db);
    const dispatch = vi.fn().mockRejectedValueOnce(new Error('Queue unavailable')).mockResolvedValue(undefined);
    const service = analysisService(db.models, { models: h.service.models, registry: h.registry, dispatch });
    const configuration = { modules: ['annotations'] };
    await expect(service.create(h.profileId, configuration, 'publish-retry')).rejects.toThrow('Queue unavailable');
    const run = await service.create(h.profileId, configuration, 'publish-retry');
    expect(run.duplicate).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(await service.models.AnalysisRun.countDocuments({ profileId: h.profileId })).toBe(1);
    await service.cancel(run.analysisId);
  });
});

describe('private upload tickets', () => {
  const secret = 'serverless-upload-test-secret-at-least-32-characters';
  function ticket(size = 4) {
    return signJwt({ sub: 'owner-a', pathname: 'uploads/owner-a/random/input.vcf', name: 'input.vcf', size },
      secret, { audience: 'helixa-upload', expiresInSeconds: 60 });
  }
  it('rejects another user and prevents upload tickets from becoming API sessions', () => {
    vi.stubEnv('JWT_SECRET', secret);
    expect(() => readUploadTicket(ticket(), 'owner-b')).toThrow('inaccessible');
    expect(verifyJwt(ticket(), secret)).toBeNull();
  });
  it('streams only the signed pathname and rejects oversized stored content', async () => {
    vi.stubEnv('JWT_SECRET', secret);
    const directory = await mkdtemp(join(tmpdir(), 'helixa-blob-test-'));
    const getBlob = vi.fn(async () => ({ statusCode: 200, stream: Readable.toWeb(Readable.from([Buffer.from('test')])) }));
    try {
      const path = join(directory, 'valid');
      await downloadUpload({ ticket: ticket(), url: 'https://untrusted.invalid/' }, 'owner-a', path, 32, getBlob);
      expect(getBlob.mock.calls[0][0]).toBe('uploads/owner-a/random/input.vcf');
      expect(await readFile(path, 'utf8')).toBe('test');
      await expect(downloadUpload({ ticket: ticket(3) }, 'owner-a', join(directory, 'oversized'), 32, getBlob))
        .rejects.toThrow('exceeds declared size');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
