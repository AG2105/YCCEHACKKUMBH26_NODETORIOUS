import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { ModuleRegistry } from '../src/modules/analysis/registry.js';
import { registerPredictionAdapter } from '../src/modules/analysis/predictionAdapter.js';
import { analysisRoutes } from '../src/modules/analysis/analysis.routes.js';

describe('predictionAdapter', () => {
  it('registers prediction module and maps ProfileAnalysisRequest via MlClient', async () => {
    const registry = new ModuleRegistry();
    const fakeResult = {
      schemaVersion: '1.0.0',
      analysisId: 'analysis:00000000-0000-4000-8000-000000000001',
      predictionTask: 'subtype_classification',
      predictedClass: 'Basal',
      continuousResponse: null,
      classProbabilities: [
        { classId: 'Basal', probability: 0.42 },
        { classId: 'Other', probability: 0.58 },
      ],
      featureContributions: [{ featureId: 'TP53', value: 1.25, method: 'binary indicator' }],
      modelId: 'metabric-panel',
      modelVersion: '0.1.0',
      uncertainty: { method: 'bootstrap', lower: 0.3, upper: 0.55 },
      featureSchemaVersion: 'metabric-panel-v1',
      warnings: [],
    };
    const fakeMl = {
      health: vi.fn().mockResolvedValue({ status: 'ok' }),
      execute: vi.fn().mockResolvedValue(fakeResult),
    };

    registerPredictionAdapter(registry, { ml: fakeMl });
    const mod = registry.get('prediction');
    expect(mod).toBeTruthy();

    const readiness = await mod.readiness({ profile: { mutations: [{ mutationId: 'm1' }] } });
    expect(readiness.ready).toBe(true);

    const out = await mod.handler({
      analysisId: 'analysis:00000000-0000-4000-8000-000000000001',
      moduleId: 'prediction',
      profile: { mutations: [{ mutationId: 'm1', gene: 'TP53' }], sampleMetadata: [] },
    });
    expect(out.status).toBe('COMPLETED');
    expect(out.data.predictedClass).toBe('Basal');
  });
});

describe('POST /api/v1/analyses/:analysisId/counterfactual', () => {
  it('forwards profile and perturbation options to the ML counterfactual endpoint', async () => {
    const fetchSpy = vi.fn(async () => new globalThis.Response(
      JSON.stringify({
        analysisId: 'analysis:00000000-0000-4000-8000-000000000001',
        researchOnly: true,
        status: 'crossed',
        thresholdCrossed: true,
        edits: [{ featureId: 'TP53', from: 0, to: 1 }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    ));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy;

    try {
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        req.id = 'req-cf-test';
        req.user = { userId: 'u1' };
        next();
      });
      app.use('/api/v1', analysisRoutes({
        service: {
          settings: { ANALYSIS_PROFILE_MAX_RECORDS: 50000, ANALYSIS_PROFILE_MAX_BYTES: 67108864 },
          registry: { list: () => [] },
          get: async () => ({
            analysisId: 'analysis:00000000-0000-4000-8000-000000000001',
            profileId: 'profile:1',
          }),
          profiles: {
            getCanonicalMutationProfile: async () => ({
              profileId: 'profile:1',
              sampleMetadata: [{ sampleId: 'S1', genomeBuild: 'GRCh37', sequencingType: 'WES' }],
              mutations: [],
              copyNumberSegments: [],
            }),
          },
        },
      }));

      const res = await request(app)
        .post('/api/v1/analyses/analysis:00000000-0000-4000-8000-000000000001/counterfactual')
        .send({ maxEdits: 2, featureOverrides: { TP53: 1 } });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('crossed');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
