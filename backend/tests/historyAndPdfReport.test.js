import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { buildOncologyReportPdf } from '../src/modules/reports/pdfGenerator.js';
import { analysisRoutes } from '../src/modules/analysis/analysis.routes.js';

describe('buildOncologyReportPdf', () => {
  it('generates a valid PDF-1.4 buffer containing analysis and case metadata', () => {
    const pdf = buildOncologyReportPdf({
      result: {
        analysisId: 'ana_001',
        profileId: 'prof_001',
        status: 'COMPLETED',
        mutationOverview: { mutationCount: 12, genomeBuilds: ['GRCh38'] },
        provenance: { sources: [{ name: 'Ensembl VEP', version: '112' }] },
      },
      case: { caseId: 'case_001', cancerType: 'Breast Invasive Carcinoma' },
      runStatus: 'COMPLETED',
      moduleStates: [{ module: 'annotations', status: 'COMPLETED', reusedFrom: null }],
    });

    const text = pdf.toString('utf8');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.includes('%%EOF')).toBe(true);
    expect(text.includes('ana_001')).toBe(true);
    expect(text.includes('Ensembl VEP')).toBe(true);
  });
});

describe('GET /api/v1/analysis/history', () => {
  it('returns only analysis runs belonging to the authenticated user', async () => {
    const fakeCases = [
      { caseId: 'case_u1', ownerId: 'user_1', externalCaseId: 'EXT-1', cancerType: 'LUAD' },
      { caseId: 'case_u2', ownerId: 'user_2', externalCaseId: 'EXT-2', cancerType: 'BRCA' },
    ];
    const fakeRuns = [
      { analysisId: 'ana_u1_old', caseId: 'case_u1', profileId: 'p1', status: 'COMPLETED', progress: 100, successfulCoverage: 1, slots: [], warnings: [], createdAt: new Date('2026-12-18T01:00:00Z'), startedAt: null, completedAt: null, failure: null },
      { analysisId: 'ana_u1_new', caseId: 'case_u1', profileId: 'p2', status: 'RUNNING', progress: 50, successfulCoverage: 0.5, slots: [], warnings: [], createdAt: new Date('2026-12-18T02:00:00Z'), startedAt: null, completedAt: null, failure: null },
      { analysisId: 'ana_u2', caseId: 'case_u2', profileId: 'p3', status: 'COMPLETED', progress: 100, successfulCoverage: 1, slots: [], warnings: [], createdAt: new Date('2026-12-18T03:00:00Z'), startedAt: null, completedAt: null, failure: null },
    ];

    const fakePersistence = {
      Case: {
        find(query) {
          const matched = fakeCases.filter((c) => c.ownerId === query.ownerId);
          return { select: () => ({ lean: async () => matched }) };
        },
      },
    };
    const fakeModels = {
      AnalysisRun: {
        find(query) {
          const allowed = new Set(query.caseId.$in);
          const matched = fakeRuns
            .filter((r) => allowed.has(r.caseId))
            .sort((a, b) => b.createdAt - a.createdAt);
          return {
            sort: () => ({
              limit: (n) => ({
                select: () => ({ lean: async () => matched.slice(0, n) }),
              }),
            }),
          };
        },
      },
    };

    const app = express();
    app.use((req, _res, next) => {
      req.id = 'req-history-test';
      req.user = { userId: 'user_1' };
      next();
    });
    app.use('/api/v1', analysisRoutes({
      persistence: fakePersistence,
      service: {
        persistence: fakePersistence,
        models: fakeModels,
        registry: { list: () => [] },
      },
    }));

    const res = await request(app).get('/api/v1/analysis/history');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.runs.map((r) => r.analysisId)).toEqual(['ana_u1_new', 'ana_u1_old']);
    expect(res.body.data.runs[0].cancerType).toBe('LUAD');
  });
});
