import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { signJwt } from '../src/modules/auth/jwt.js';
import { requireAuth } from '../src/modules/auth/auth.middleware.js';
import { createAssistantRouter } from '../src/modules/assistant/index.js';
import errorHandler from '../src/middleware/errorHandler.js';

const TEST_SECRET = 'synthetic-test-jwt-secret-at-least-32-bytes';

function makeQuery(result) {
  const chain = {
    sort() { return chain; },
    limit() { return chain; },
    select() { return chain; },
    lean: async () => result,
  };
  return chain;
}

function createFakeStore() {
  const cases = [
    {
      caseId: 'case:11111111-1111-1111-1111-111111111111',
      ownerId: 'user_a',
      displayLabel: 'Melanoma Cohort Case 1',
      cancerType: 'melanoma',
      status: 'ACTIVE',
      researchNotes: 'BRAF V600E synthetic benchmark case',
    },
    {
      caseId: 'case:22222222-2222-2222-2222-222222222222',
      ownerId: 'user_b',
      displayLabel: 'Private Case User B',
      cancerType: 'glioma',
      status: 'ACTIVE',
    },
  ];

  const profiles = [
    {
      profileId: 'profile:11111111-1111-1111-1111-111111111111',
      caseId: 'case:11111111-1111-1111-1111-111111111111',
      genomeBuild: 'GRCh38',
      mutationCount: 2,
      segmentCount: 1,
      status: 'READY',
      sampleMetadata: [{ sampleId: 'S1', tumourPurity: 0.78 }],
      dataQuality: { missingGeneCount: 0 },
      readiness: { clonalEvolution: true },
      validationWarnings: [],
    },
  ];

  const mutations = [
    {
      profileId: 'profile:11111111-1111-1111-1111-111111111111',
      caseId: 'case:11111111-1111-1111-1111-111111111111',
      mutationId: 'mut_1',
      ordinal: 1,
      chromosome: '7',
      position: 140753336,
      gene: 'BRAF',
      variantType: 'SBS',
      vaf: 0.44,
      totalCopyNumber: 2,
      payload: {
        referenceAllele: 'A',
        alternateAllele: 'T',
        consequence: 'missense_variant',
        proteinChange: 'p.V600E',
      },
    },
    {
      profileId: 'profile:11111111-1111-1111-1111-111111111111',
      caseId: 'case:11111111-1111-1111-1111-111111111111',
      mutationId: 'mut_2',
      ordinal: 2,
      chromosome: '17',
      position: 7675088,
      gene: 'TP53',
      variantType: 'SBS',
      vaf: 0.31,
      totalCopyNumber: 2,
      payload: {
        referenceAllele: 'C',
        alternateAllele: 'T',
        consequence: 'missense_variant',
        proteinChange: 'p.R175H',
      },
    },
  ];

  const runs = [
    {
      analysisId: 'analysis:11111111-1111-1111-1111-111111111111',
      caseId: 'case:11111111-1111-1111-1111-111111111111',
      profileId: 'profile:11111111-1111-1111-1111-111111111111',
      status: 'COMPLETED',
      slots: [
        { moduleId: 'pathways', status: 'COMPLETED', artifactId: 'art_path' },
        { moduleId: 'clinicalEvidence', status: 'COMPLETED', artifactId: 'art_ev' },
        { moduleId: 'signatures', status: 'FAILED', artifactId: null },
      ],
    },
  ];

  const artifacts = {
    art_path: {
      data: {
        graphVersion: 'string-reactome-1',
        metricDefinition: 'PageRank mass',
        pathways: [
          {
            pathwayId: 'R-HSA-5673001',
            name: 'RAF/MAP kinase cascade',
            disruptionScore: 0.912,
            affectedGenes: ['BRAF'],
          },
        ],
      },
    },
    art_ev: {
      data: [
        {
          id: 202,
          gene: 'BRAF',
          evidenceType: 'PREDICTIVE',
          evidenceLevel: 'A',
          evidenceDirection: 'SUPPORTS',
          significance: 'SENSITIVITYRESPONSE',
          disease: { name: 'Melanoma' },
          therapies: [{ name: 'Vemurafenib' }],
          description: 'BRAF V600E confers sensitivity to Vemurafenib in Melanoma.',
          publication: { pmid: '21639808' },
        },
      ],
    },
  };

  const threads = new Map();

  const persistence = {
    Case: {
      db: {},
      findOne(filter) {
        return makeQuery(cases.find((c) => c.caseId === filter.caseId && c.ownerId === filter.ownerId) ?? null);
      },
      async exists(filter) {
        return cases.some((c) => c.caseId === filter.caseId && c.ownerId === filter.ownerId);
      },
    },
    MutationProfile: {
      find(filter) {
        return makeQuery(profiles.filter((p) => p.caseId === filter.caseId));
      },
    },
    Mutation: {
      find(filter) {
        return makeQuery(mutations.filter((m) => m.profileId === filter.profileId));
      },
    },
  };

  const analysisSvc = {
    models: {
      AnalysisRun: {
        db: { collection: () => ({ findOne: async () => null }) },
        findOne(filter) {
          return makeQuery(
            runs.find(
              (r) =>
                r.caseId === filter.caseId &&
                (!filter.analysisId || r.analysisId === filter.analysisId)
            ) ?? null
          );
        },
      },
    },
    async readArtifact(artifactId) {
      return artifacts[artifactId];
    },
  };

  const models = {
    AssistantThread: {
      findOne(filter) {
        const key = `${filter.ownerId}:${filter.caseId}`;
        return makeQuery(threads.get(key) ?? null);
      },
      async deleteOne(filter) {
        threads.delete(`${filter.ownerId}:${filter.caseId}`);
        return { deletedCount: 1 };
      },
      async findOneAndUpdate(filter, update) {
        const key = `${filter.ownerId}:${filter.caseId}`;
        const existing = threads.get(key) ?? {
          ownerId: filter.ownerId,
          caseId: filter.caseId,
          messages: [],
        };
        const toPush = update.$push?.messages?.$each ?? [];
        existing.messages = [...existing.messages, ...toPush].slice(-40);
        threads.set(key, existing);
        return existing;
      },
    },
  };

  return { persistence, analysisSvc, models };
}

function buildApp(store) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = 'req-test';
    next();
  });
  app.use('/api/v1', requireAuth({ secret: TEST_SECRET }));
  app.use('/api/v1/assistant', createAssistantRouter(store));
  app.use(errorHandler);
  return app;
}

describe('Case-context-aware RAG Assistant API', () => {
  let app;
  let tokenUserA;
  let tokenUserADoctor;
  let tokenUserB;

  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    // Unit fixtures exercise the deterministic responder without using local API credentials.
    vi.stubEnv('GEMINI_API_KEY', '');
    app = buildApp(createFakeStore());
    tokenUserA = signJwt({ sub: 'user_a', email: 'a@example.com', name: 'Patient A', role: 'patient' }, TEST_SECRET, { expiresInSeconds: 300 });
    tokenUserADoctor = signJwt({ sub: 'user_a', email: 'a@example.com', name: 'Dr A', role: 'doctor' }, TEST_SECRET, { expiresInSeconds: 300 });
    tokenUserB = signJwt({ sub: 'user_b', email: 'b@example.com', name: 'User B', role: 'patient' }, TEST_SECRET, { expiresInSeconds: 300 });
  });

  it('indexes case metadata, mutations, pathways, and clinical evidence into RAG context', async () => {
    const res = await request(app)
      .get('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/context')
      .set('Authorization', `Bearer ${tokenUserA}`);

    expect(res.status).toBe(200);
    expect(res.body.data.summary.displayLabel).toBe('Melanoma Cohort Case 1');
    expect(res.body.data.summary.totalIndexedChunks).toBeGreaterThanOrEqual(5);
    expect(res.body.data.summary.completedModules).toContain('pathways');
    expect(res.body.data.suggestedPrompts.length).toBeGreaterThan(0);
  });

  it('enforces case ownership so User B cannot query User A case context or chat', async () => {
    const res = await request(app)
      .post('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/chat')
      .set('Authorization', `Bearer ${tokenUserB}`)
      .send({ message: 'Summarize BRAF mutations' });

    expect(res.status).toBe(404);
  });

  it('retrieves cited evidence & pathway facts and adapts tone to user role', async () => {
    const patientChat = await request(app)
      .post('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/chat')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ message: 'What therapies or CIViC evidence apply to BRAF?' });

    expect(patientChat.status).toBe(200);
    expect(patientChat.body.data.role).toBe('patient');
    expect(patientChat.body.data.assistantMessage.content).toContain('Vemurafenib');
    expect(patientChat.body.data.assistantMessage.content).toContain('Educational guide only');
    expect(patientChat.body.data.assistantMessage.citations.length).toBeGreaterThan(0);

    const doctorChat = await request(app)
      .post('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/chat')
      .set('Authorization', `Bearer ${tokenUserADoctor}`)
      .send({ message: 'Which COSMIC signatures were found?' });

    expect(doctorChat.status).toBe(200);
    expect(doctorChat.body.data.role).toBe('doctor');
    expect(doctorChat.body.data.assistantMessage.content).toContain('has not completed');
  });

  it('persists and clears case-scoped conversation history', async () => {
    await request(app)
      .post('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/chat')
      .set('Authorization', `Bearer ${tokenUserA}`)
      .send({ message: 'Which pathways are disrupted?' });

    const history = await request(app)
      .get('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/history')
      .set('Authorization', `Bearer ${tokenUserA}`);

    expect(history.status).toBe(200);
    expect(history.body.data.messages).toHaveLength(2);

    const cleared = await request(app)
      .delete('/api/v1/assistant/cases/case:11111111-1111-1111-1111-111111111111/history')
      .set('Authorization', `Bearer ${tokenUserA}`);

    expect(cleared.status).toBe(200);
    expect(cleared.body.data.cleared).toBe(true);
  });
});
