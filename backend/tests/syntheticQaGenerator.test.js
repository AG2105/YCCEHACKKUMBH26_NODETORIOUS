import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { Buffer } from 'node:buffer';
import { ingestionRoutes } from '../src/modules/ingestion/ingestion.routes.js';
import { generateSyntheticMutationFile } from '../src/modules/ingestion/qa/syntheticGenerator.js';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = 'req-qa-test';
    next();
  });
  app.use('/api/v1/ingestion', ingestionRoutes());
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({
      success: false,
      error: { code: err.code || 'ERROR', message: err.message },
    });
  });
  return app;
}

describe('Synthetic VCF/MAF QA Generator', () => {
  it('generates deterministic valid VCF and MAF files that pass /ingestion/normalize', async () => {
    const app = buildApp();

    const vcfGen = await request(app)
      .post('/api/v1/ingestion/generate-qa')
      .send({ format: 'vcf', mode: 'valid', count: 5, seed: 42 });
    expect(vcfGen.status).toBe(200);
    expect(vcfGen.body.data.recordCount).toBe(5);
    expect(vcfGen.body.data.injectedFaults).toEqual([]);

    const vcfNorm = await request(app)
      .post('/api/v1/ingestion/normalize')
      .attach('file', Buffer.from(vcfGen.body.data.content, 'utf8'), vcfGen.body.data.filename);
    expect(vcfNorm.status).toBe(200);
    expect(vcfNorm.body.data.profile.mutations).toHaveLength(5);

    const mafGen = await request(app)
      .post('/api/v1/ingestion/generate-qa')
      .send({ format: 'maf', mode: 'valid', count: 4, seed: 42 });
    expect(mafGen.status).toBe(200);

    const mafNorm = await request(app)
      .post('/api/v1/ingestion/normalize')
      .attach('file', Buffer.from(mafGen.body.data.content, 'utf8'), mafGen.body.data.filename);
    expect(mafNorm.status).toBe(200);
    expect(mafNorm.body.data.profile.mutations).toHaveLength(4);
  });

  it('generates fault-injected VCF/MAF files that trigger ingestion errors', async () => {
    const app = buildApp();
    const errGen = generateSyntheticMutationFile({
      format: 'vcf',
      mode: 'error',
      faultType: 'missing_header',
      count: 3,
    });
    expect(errGen.injectedFaults).toContain('missing_chrom_header');

    const normRes = await request(app)
      .post('/api/v1/ingestion/normalize')
      .attach('file', Buffer.from(errGen.content, 'utf8'), errGen.filename);
    expect(normRes.status).toBeGreaterThanOrEqual(400);
  });

  it('supports ?download=true for direct file download', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/ingestion/generate-qa?download=true')
      .send({ format: 'maf', mode: 'valid', count: 2 });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment; filename=');
    expect(res.text).toContain('Hugo_Symbol');
  });
});
