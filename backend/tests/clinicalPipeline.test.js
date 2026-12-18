import { Buffer } from 'node:buffer';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import request from './helpers/authenticatedApp.js';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import {createTestApp as createApp} from './helpers/authenticatedApp.js';
import { createClinicalPipeline } from '../src/modules/evidence/evidence.pipeline.js';
import { createEvidenceService } from '../src/modules/evidence/evidence.service.js';
import { EvidenceRepository } from '../src/modules/evidence/evidence.repository.js';
import { annotateMutationProfile } from '../src/modules/annotations/annotations.service.js';
import { analysisService } from '../src/modules/analysis/analysis.service.js';
import { AnalysisWorker } from '../src/modules/analysis/worker.js';
import { createProductionRegistry } from '../src/modules/analysis/productionRegistry.js';
import { analysisModels, initializeAnalyses } from '../src/models/analysis.js';
import { profileService } from '../src/modules/profiles/profiles.service.js';
import { clinicalReportStore } from '../src/modules/evidence/evidence.reports.js';
import { CivicError } from '../src/integrations/civic/civic.client.js';
import { record, variant } from './fixtures/evidence.js';
let db;
beforeAll(async () => { db = await isolatedMongo(); }, 120000);
afterAll(async () => { await db?.close(); });
function services({ unavailable = false, missing = false } = {}) {
  const vepClient = { annotateMutations: vi.fn(async mutations => new Map(mutations.map(m => [m.mutationId, {
    source: missing ? 'unavailable' : 'ensembl_vep',
    vepRecord: missing ? null : { transcript_consequences: [{ canonical: 1, gene_symbol: 'BRAF', transcript_id: 'ENST_TEST', consequence_terms: ['missense_variant'], amino_acids: 'V/E', protein_start: 600 }] },
  }]))) };
  const client = { findVariants: vi.fn(async () => { if (unavailable) throw new CivicError('PROVIDER_UNAVAILABLE', 'Unavailable'); return [variant]; }), getRecords: vi.fn(async () => ({ evidence: [record], assertions: [] })) };
  const evidenceService = createEvidenceService(new EvidenceRepository({ client }));
  const pipeline = createClinicalPipeline(db.models, { evidenceService, annotate: p => annotateMutationProfile(p, { vepClient }) });
  return { pipeline, client, vepClient };
}
async function upload(pipeline) {
  const app = createApp({ persistence: { models: db.models }, clinicalPipeline: pipeline });
  const c = await request(app).post('/api/v1/cases').send({ displayLabel: 'SYNTHETIC pipeline', cancerType: 'melanoma' });
  expect(c.status).toBe(201);
  const file = Buffer.from('Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\nBRAF\tGRCh38\t7\t140753336\t140753336\tA\tT\tSYNTHETIC\n');
  const p = await request(app).post(`/api/v1/cases/${c.body.data.caseId}/profiles`).attach('file', file, 'synthetic.maf');
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  return { app, profileId: p.body.data.profile.profileId, caseId: c.body.data.caseId };
}
describe('stored mutation → annotation → clinical evidence pipeline', () => {
  it('runs case creation and MAF upload through the profile endpoint without changing stored mutations', async () => {
    const s = services(), h = await upload(s.pipeline);
    const r = await request(h.app).post(`/api/v1/profiles/${h.profileId}/clinical-evidence`).send({});
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.caseId).toBe(h.caseId);
    expect(r.body.data.results[0].status).toBe('matched');
    expect(r.body.data.clinicalEvidence).toHaveLength(1);
    expect(s.vepClient.annotateMutations).toHaveBeenCalledTimes(1);
    expect((await profileService(db.models).getCanonicalMutationProfile(h.profileId)).mutations[0].proteinChange).toBeNull();
  });
  it('persists a contract-valid evidence artifact through the production worker adapter', async () => {
    const s = services(), h = await upload(s.pipeline);
    const models = analysisModels(db.connection); await initializeAnalyses(models);
    const service = analysisService(db.models, { models, registry: createProductionRegistry(db.models, { pipeline: s.pipeline }) });
    const run = await service.create(h.profileId, { modules: ['clinicalEvidence'] });
    await new AnalysisWorker(service).drain();
    expect((await service.get(run.analysisId)).status).toBe('COMPLETED');
    const artifact = await service.results(run.analysisId, 'clinicalEvidence');
    expect(artifact.result.data[0].sourceDatabase).toBe('CIViC');
    const detailed = await clinicalReportStore(db.connection).read(run.analysisId);
    expect(detailed.results[0].status).toBe('matched');
    const app = createApp({ persistence: { models: db.models }, analysis: { service } });
    const response = await request(app).get(`/api/v1/analyses/${run.analysisId}/clinical-evidence`);
    expect(response.status).toBe(200);expect(response.body.data.profileId).toBe(h.profileId);
  });
  it('exports saved literature summaries, mutations, and curated evidence in JSON and PDF', async () => {
    const s = services(), h = await upload(s.pipeline);
    const models = analysisModels(db.connection); await initializeAnalyses(models);
    const service = analysisService(db.models, { models, registry: createProductionRegistry(db.models, { pipeline: s.pipeline }) });
    const run = await service.create(h.profileId, { modules: ['clinicalEvidence'] });
    await new AnalysisWorker(service).drain();
    await db.connection.collection('analysis_literature_reports').insertOne({ _id: run.analysisId, report: {
      status: 'complete', results: [{ gene: 'BRAF', cancerType: 'melanoma', papers: [{ pmid: '123', title: 'Synthetic study', url: 'https://pubmed.ncbi.nlm.nih.gov/123/', abstract: [{ label: 'RESULTS', text: 'A synthetic association was observed.' }] }] }],
    } });
    const app = createApp({ persistence: { models: db.models }, analysis: { service, models } });
    const response = await request(app).get(`/api/v1/analyses/${run.analysisId}/report`);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.data.mutations.items).toHaveLength(1);
    expect(response.body.data.clinicalReport.results[0].status).toBe('matched');
    expect(response.body.data.literature.results[0].papers[0].summary.claims[0].citationIds).toHaveLength(1);
    const pdf = await request(app).get(`/api/v1/analyses/${run.analysisId}/report/pdf`);
    expect(pdf.status).toBe(200); expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.toString()).toContain('/Subtype /Link');
    expect(pdf.body.toString()).toContain('Synthetic study');
    expect(pdf.body.toString()).toContain('Curated clinical evidence');
  });
  it('reports annotation failure without inventing a protein change', async () => {
    const s = services({ missing: true }), h = await upload(s.pipeline);
    const result = await s.pipeline.lookupProfile(h.profileId);
    expect(result.status).toBe('unavailable');
    expect(result.results[0].status).toBe('insufficient_annotation');
    expect(s.client.findVariants).not.toHaveBeenCalled();
    const registry = createProductionRegistry(db.models, { pipeline: s.pipeline });
    await expect(registry.get('clinicalEvidence').handler({
      analysisId: 'test-missing-annotations',
      profile: await profileService(db.models).getCanonicalMutationProfile(h.profileId),
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', retryable: false });
  });
  it('never publishes provider failures as completed empty evidence', async () => {
    const s = services({ unavailable: true }), h = await upload(s.pipeline);
    const result = await s.pipeline.lookupProfile(h.profileId);
    expect(result.status).toBe('unavailable');
    const registry = createProductionRegistry(db.models, { pipeline: s.pipeline });
    await expect(registry.get('clinicalEvidence').handler({ analysisId: 'test', profile: await profileService(db.models).getCanonicalMutationProfile(h.profileId) })).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });
  it('keeps a canonical error code when required protein annotations are missing', async () => {
    const s = services({ missing: true }), h = await upload(s.pipeline);
    const registry = createProductionRegistry(db.models, { pipeline: s.pipeline });
    await expect(registry.get('clinicalEvidence').handler({ analysisId: 'missing-protein', profile: await profileService(db.models).getCanonicalMutationProfile(h.profileId) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
  it('explains successful noncoding annotation instead of calling it a provider outage', async () => {
    const s = services(), h = await upload(s.pipeline);
    s.vepClient.annotateMutations.mockImplementation(async mutations => new Map(mutations.map(m => [m.mutationId, {
      source: 'ensembl_vep', vepRecord: { transcript_consequences: [{ canonical: 1, gene_symbol: 'BRAF', consequence_terms: ['intron_variant'] }] },
    }])));
    const result = await s.pipeline.lookupProfile(h.profileId);
    expect(result.results[0].status).toBe('insufficient_annotation');
    expect(result.results[0].warnings.join(' ')).toContain('intron_variant');
    expect(s.client.findVariants).not.toHaveBeenCalled();
  });
  it('chunks profiles over 50 mutations and bypasses annotation when fields already exist', async () => {
    const s = services(), h = await upload(s.pipeline);
    const profile = await profileService(db.models).getCanonicalMutationProfile(h.profileId);
    profile.mutations = Array.from({ length: 51 }, (_, i) => ({ ...profile.mutations[0], mutationId: `m${i}`, proteinChange: 'p.V600E' }));
    const result = await s.pipeline.evaluate(profile);
    expect(result.results).toHaveLength(51);
    expect(result.clinicalEvidence[0].molecularProfile.mutationIds).toHaveLength(51);
    expect(s.vepClient.annotateMutations).not.toHaveBeenCalled();
  });
});
