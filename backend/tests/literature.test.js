import { signJwt } from '../src/modules/auth/jwt.js';
import { Buffer } from 'node:buffer';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { PubMedClient, parseArticles } from '../src/integrations/pubmed/pubmed.client.js';
import { buildLiteratureQueries, createLiteratureService } from '../src/modules/literature/literature.service.js';
import { ProviderError } from '../src/clients/http.js';
import request, { createTestApp, TEST_SECRET } from './helpers/authenticatedApp.js';
import { isolatedMongo } from './helpers/isolatedMongo.js';
import { analysisModels, initializeAnalyses } from '../src/models/analysis.js';
import { analysisService } from '../src/modules/analysis/analysis.service.js';
import { createProductionRegistry } from '../src/modules/analysis/productionRegistry.js';
const xml = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">123</PMID><Article><ArticleTitle>EGFR &amp; lung research</ArticleTitle><Journal><Title>Test journal</Title><JournalIssue><PubDate><Year>2025</Year></PubDate></JournalIssue></Journal><Abstract><AbstractText Label="RESULTS">Synthetic research abstract.</AbstractText></Abstract><PublicationTypeList><PublicationType>Clinical Trial</PublicationType></PublicationTypeList></Article><CommentsCorrectionsList><CommentsCorrections RefType="RetractionIn"><PMID>456</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="doi">10.123/test</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;
const profile = { profileId: 'profile:test', sampleMetadata: [{ sampleId: 'SYNTH', cancerType: 'lung adenocarcinoma' }], mutations: [{ mutationId: 'mutation:test', sampleId: 'SYNTH', gene: 'EGFR', proteinChange: 'p.L858R' }] };
describe('PubMed retrieval', () => {
  it('preserves abstracts, identifiers and retraction metadata', () => {
    expect(parseArticles(xml)[0]).toMatchObject({ pmid: '123', title: 'EGFR & lung research', retracted: true, doi: '10.123/test', publicationTypes: ['Clinical Trial'], abstract: [{ label: 'RESULTS', text: 'Synthetic research abstract.' }] });
    expect(parseArticles(xml.replace(/<Abstract>.*?<\/Abstract>/s, ''))[0].abstract).toEqual([]);
    expect(() => parseArticles('<broken>')).toThrow();
    expect(() => parseArticles('<!ENTITY x "unsafe">' + xml)).toThrow();
  });
  it('uses broader gene-level queries when protein annotation is missing', () => {
    const input = structuredClone(profile); input.mutations[0].proteinChange = null;
    expect(buildLiteratureQueries(input)[0]).toMatchObject({ scope: 'gene_and_disease', proteinChange: null });
    expect(buildLiteratureQueries(input)[0].query).not.toContain('L858R');
    expect(buildLiteratureQueries({ ...profile, mutations: [profile.mutations[0], profile.mutations[0]] })).toHaveLength(1);
  });
  it('fetches and caches matching PubMed records', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new globalThis.Response(JSON.stringify({ esearchresult: { count: '1', idlist: ['123'] } }))).mockResolvedValueOnce(new globalThis.Response(xml));
    const client = new PubMedClient({ fetchImpl, intervalMs: 0 });
    expect((await client.search('synthetic query')).papers[0].pmid).toBe('123');
    expect((await client.search('synthetic query')).retrievalMode).toBe('memory_cache');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('rejects incomplete results and does not cache them', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new globalThis.Response(JSON.stringify({ esearchresult: { count: '1', idlist: ['456'] } }))).mockResolvedValueOnce(new globalThis.Response(xml));
    const client = new PubMedClient({ fetchImpl, intervalMs: 0 });
    await expect(client.search('test')).rejects.toMatchObject({ code: 'INCOMPLETE_RESPONSE' });
    expect(client.cache.size).toBe(0);
  });
  it('keeps outages separate from no hits and limits search groups', async () => {
    const client = { search: vi.fn(async () => { throw new ProviderError('PubMed', 'TIMEOUT'); }) };
    const result = await createLiteratureService({ client }).lookup(profile);
    expect(result.status).toBe('unavailable'); expect(result.results[0].total).toBeNull();
    const many = { ...profile, mutations: Array.from({ length: 7 }, (_, i) => ({ ...profile.mutations[0], gene: `GENE${i}` })) };
    expect((await createLiteratureService({ client }).lookup(many)).omittedGroups).toBe(2);
  });
});
let db;
beforeAll(async () => { db = await isolatedMongo(); }, 120000);
afterAll(async () => { await db?.close(); });
it('saves literature independently and enforces case ownership', async () => {
  const models = analysisModels(db.connection); await initializeAnalyses(models);
  const service = analysisService(db.models, { models, registry: createProductionRegistry(db.models) });
  const literature = { lookup: vi.fn(async () => ({ schemaVersion: '1.0.0', source: 'PubMed', status: 'complete', results: [], generatedAt: new Date().toISOString() })) };
  const app = createTestApp({ persistence: { models: db.models }, analysis: { service, models, literature } });
  const c = await request(app).post('/api/v1/cases').send({ displayLabel: 'Synthetic literature case', cancerType: 'lung adenocarcinoma' });
  const file = Buffer.from('Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tHGVSp_Short\nEGFR\tGRCh38\t7\t55191822\t55191822\tT\tG\tSYNTH\tp.L858R\n');
  const p = await request(app).post(`/api/v1/cases/${c.body.data.caseId}/profiles`).attach('file', file, 'synthetic.maf');
  const run = await service.create(p.body.data.profile.profileId, { modules: ['clinicalEvidence'] });
  const path = `/api/v1/analyses/${run.analysisId}/literature`;
  expect((await request(app).get(path)).status).toBe(404);
  const response = await request(app).post(path).send({});
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(literature.lookup.mock.calls[0][1].cancerType).toBe('lung adenocarcinoma');
  expect((await request(app).get(path)).body.data.source).toBe('PubMed');
  expect((await service.get(run.analysisId)).status).toBe('QUEUED');
  const other = `Bearer ${signJwt({sub:'another-owner'}, TEST_SECRET)}`;
  expect((await request(app).post(path).set('Authorization', other).send({})).status).toBe(404);
  expect((await request(app).get(path).set('Authorization', other)).status).toBe(404);
  expect(literature.lookup).toHaveBeenCalledTimes(1);
});
