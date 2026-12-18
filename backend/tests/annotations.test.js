import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EnsemblVepClient,
  formatVepRegionVariant,
  getEnsemblBaseUrl,
} from '../src/integrations/ensembl/vepClient.js';
import { annotateMutationProfile } from '../src/modules/annotations/annotations.service.js';
import { createAnnotationsRouter } from '../src/modules/annotations/annotations.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function loadFixture(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

const MOCK_VEP_RESPONSE = [
  {
    id: 'variant_0',
    most_severe_consequence: 'stop_gained',
    transcript_consequences: [
      {
        gene_symbol: 'BRCA2',
        gene_id: 'ENSG00000139618',
        transcript_id: 'ENST00000380152',
        biotype: 'protein_coding',
        canonical: 1,
        impact: 'HIGH',
        consequence_terms: ['stop_gained'],
        exon: '11/27',
        hgvsc: 'ENST00000380152.8:c.5073C>T',
        hgvsp: 'ENSP00000369497.3:p.Gln1691*',
        protein_start: 1691,
        amino_acids: 'Q/*',
        codons: 'Cag/Tag',
        domains: [{ db: 'Pfam', name: 'PF00634' }],
      },
    ],
  },
  {
    id: 'variant_1',
    most_severe_consequence: 'missense_variant',
    transcript_consequences: [
      {
        gene_symbol: 'RAD51C',
        gene_id: 'ENSG00000108384',
        transcript_id: 'ENST00000337432',
        biotype: 'protein_coding',
        canonical: 1,
        impact: 'MODERATE',
        consequence_terms: ['missense_variant'],
        hgvsp: 'ENSP00000336701.4:p.Arg258His',
        protein_start: 258,
        amino_acids: 'R/H',
        sift_prediction: 'deleterious',
        sift_score: 0.01,
        polyphen_prediction: 'probably_damaging',
        polyphen_score: 0.985,
      },
    ],
  },
  {
    id: 'variant_2',
    most_severe_consequence: 'missense_variant',
    transcript_consequences: [
      {
        gene_symbol: 'ESR1',
        gene_id: 'ENSG00000091831',
        transcript_id: 'ENST00000440973',
        biotype: 'protein_coding',
        canonical: 1,
        impact: 'MODERATE',
        consequence_terms: ['missense_variant'],
        hgvsp: 'ENSP00000405330.1:p.Tyr537Cys',
        protein_start: 537,
        amino_acids: 'Y/C',
      },
    ],
  },
];

describe('Ensembl VEP client', () => {
  it('routes GRCh38 and GRCh37 to the correct Ensembl REST endpoints', () => {
    expect(getEnsemblBaseUrl('GRCh38')).toBe('https://rest.ensembl.org');
    expect(getEnsemblBaseUrl('GRCh37')).toBe('https://grch37.rest.ensembl.org');
    expect(() => getEnsemblBaseUrl('hg18')).toThrow('Unsupported genomeBuild');
  });

  it('formats SNVs, deletions, and insertions for VEP region POST', () => {
    expect(
      formatVepRegionVariant({
        mutationId: 'm1',
        chromosome: 'chr17',
        position: 7675088,
        referenceAllele: 'C',
        alternateAllele: 'T',
      })
    ).toBe('17 7675088 7675088 C/T + m1');

    expect(
      formatVepRegionVariant({
        mutationId: 'm2',
        chromosome: '13',
        position: 100,
        referenceAllele: 'ATG',
        alternateAllele: 'A',
      })
    ).toBe('13 101 102 TG/- + m2');

    expect(
      formatVepRegionVariant({
        mutationId: 'm3',
        chromosome: '1',
        position: 200,
        referenceAllele: 'A',
        alternateAllele: 'AGT',
      })
    ).toBe('1 201 200 -/GT + m3');
  });

  it('retries on 429 rate-limit and caches annotated variants', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: () => '0' },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => MOCK_VEP_RESPONSE,
      });

    const client = new EnsemblVepClient({ fetchImpl: fetchMock, retryDelayMs: 1 });
    const profile = loadFixture('contracts/biological/fixtures/sample-mutation-profile.fixture.json');

    const first = await annotateMutationProfile(profile, { vepClient: client });
    expect(first.summary.vepAnnotatedCount).toBe(3);
    expect(first.summary.fallbackCount).toBe(0);
    expect(first.annotatedMutations[0].proteinChange).toBe('p.Q1691*');
    expect(first.annotatedMutations[1].sift).toEqual({ prediction: 'deleterious', score: 0.01 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second call should hit in-memory cache with zero additional fetch calls
    const second = await annotateMutationProfile(profile, { vepClient: client });
    expect(second.annotatedMutations[0].annotationSource).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back cleanly without fabricating fields when Ensembl is unreachable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network offline'));
    const client = new EnsemblVepClient({ fetchImpl: fetchMock, maxRetries: 0 });
    const profile = loadFixture('contracts/biological/fixtures/sample-mutation-profile.fixture.json');

    const result = await annotateMutationProfile(profile, { vepClient: client });
    expect(result.summary.totalMutations).toBe(3);
    expect(result.summary.vepAnnotatedCount).toBe(0);
    expect(result.summary.fallbackCount).toBe(3);
    expect(result.annotatedMutations[0].annotationSource).toBe('fallback_input');
    expect(result.annotatedMutations[0].consequence).toBeNull();
    expect(result.annotatedMutations[2].proteinChange).toBe('p.Y537C');
  });
});

describe('Annotations Express router', () => {
  it('POST /annotate returns VariantAnnotationResult envelope', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => MOCK_VEP_RESPONSE,
    });
    const client = new EnsemblVepClient({ fetchImpl: fetchMock });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-1';
      next();
    });
    app.use('/api/v1/annotations', createAnnotationsRouter({ vepClient: client }));

    const profile = loadFixture('contracts/biological/fixtures/sample-mutation-profile.fixture.json');
    const res = await request(app).post('/api/v1/annotations/annotate').send(profile);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.sampleId).toBe('SYNTH_TUMOR_001');
    expect(res.body.data.summary.uniqueGenes).toBe(3);
  });

  it('POST /annotate rejects invalid payload with 400', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1/annotations', createAnnotationsRouter());
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ success: false, error: { message: err.message } });
    });

    const res = await request(app).post('/api/v1/annotations/annotate').send({ bad: true });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
