import { describe, it, expect, vi } from 'vitest';
import request from './helpers/authenticatedApp.js';
import {createTestApp as createApp} from './helpers/authenticatedApp.js';
import { CivicClient, CivicError } from '../src/integrations/civic/civic.client.js';
import { mapBundle } from '../src/integrations/civic/civic.mapper.js';
import { EvidenceRepository } from '../src/modules/evidence/evidence.repository.js';
import { createEvidenceService } from '../src/modules/evidence/evidence.service.js';
import { normalizeVariantName, selectVariants } from '../src/modules/evidence/evidence.matcher.js';
import { validateContract } from '../src/contracts/validator.js';
import { input, variant, record } from './fixtures/evidence.js';

function setup(records = [record], options = {}) {
  const client = { findVariants: vi.fn(async () => [variant]), getRecords: vi.fn(async () => ({ evidence: records, assertions: [] })) };
  const repository = new EvidenceRepository({ client, ...options });
  return { client, repository, service: createEvidenceService(repository) };
}
const json = (data, status = 200) => new globalThis.Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

describe('clinical evidence', () => {
  it('normalizes supported notation without substring matching', () => {
    expect(normalizeVariantName('p.Val600Glu')).toBe('V600E');
    expect(selectVariants([variant], { gene: 'BRAF', proteinChange: 'V600' })).toEqual([]);
    expect(selectVariants([variant], { gene: 'TP53', civicVariantId: 1 })).toEqual([]);
  });
  it('preserves source fields and satisfies shared evidence/graph contracts', async () => {
    const response = await setup().service.lookup(input);
    expect(response.results[0].status).toBe('matched');
    expect(response.results[0].evidence[0].publication.pmid).toBe('123');
    expect(response.results[0].evidence[0].significance).toBe('SENSITIVITYRESPONSE');
    expect(validateContract('ClinicalEvidence', response.clinicalEvidence[0]).valid).toBe(true);
    const graph = validateContract('KnowledgeGraph', response.graph);
    expect(graph.valid, JSON.stringify(graph.errors)).toBe(true);
  });
  it('keeps different cancer contexts and complex profiles outside conservative handover', async () => {
    const complex = structuredClone(record);
    complex.molecularProfile.isComplex = true;
    const a = await setup([complex]).service.lookup(input);
    expect(a.results[0].status).toBe('context_only');
    expect(a.clinicalEvidence).toEqual([]);
    const b = await setup().service.lookup({ ...input, cancerType: { name: 'lung cancer' } });
    expect(b.results[0].evidence[0].match.disease).toBe('different_context');
    expect(b.clinicalEvidence).toEqual([]);
  });
  it('does not turn negative direction into resistance or use retracted findings', async () => {
    const r = structuredClone(record);
    r.evidenceDirection = 'DOES_NOT_SUPPORT'; r.source.retracted = true;
    const response = await setup([r]).service.lookup(input);
    expect(response.results[0].evidence[0].evidenceDirection).toBe('DOES_NOT_SUPPORT');
    expect(response.results[0].evidence[0].significance).toBe('SENSITIVITYRESPONSE');
    expect(response.clinicalEvidence).toEqual([]);
  });
  it('distinguishes no evidence, missing annotations and ambiguous variants', async () => {
    expect((await setup([]).service.lookup(input)).results[0].status).toBe('no_matching_evidence');
    const s = setup();
    expect((await s.service.lookup({ mutations: [{ mutationId: 'm', gene: 'BRAF' }] })).results[0].status).toBe('insufficient_annotation');
    expect(s.client.findVariants).not.toHaveBeenCalled();
    s.client.findVariants.mockResolvedValue([variant, { ...variant, id: 2 }]);
    expect((await s.service.lookup(input)).results[0].status).toBe('ambiguous_variant');
  });
  it('deduplicates reference requests without sharing sample/disease context', async () => {
    const s = setup();
    await Promise.all([s.service.lookup(input), s.service.lookup(input)]);
    expect(s.client.getRecords).toHaveBeenCalledTimes(1);
    const result = await s.service.lookup({ ...input, sampleId: 'private-sample', cancerType: { name: 'lung' } });
    expect(result.results[0].status).toBe('context_only');
    expect(result.results[0].retrieval.mode).toBe('memory_cache');
    expect(JSON.stringify(s.repository.exportSnapshot())).not.toContain('private-sample');
  });
  it('uses dated snapshot fallback and reports uncovered variants honestly', async () => {
    const bundle = mapBundle(variant, { evidence: [record], assertions: [] }, '2026-01-01T00:00:00.000Z');
    const snapshot = { schemaVersion: '1.0.0', source: 'CIViC', createdAt: bundle.retrievedAt, bundles: [bundle] };
    const s = setup([], { snapshot });
    s.client.findVariants.mockRejectedValue(new CivicError('PROVIDER_UNAVAILABLE', 'Unavailable'));
    const result = await s.service.lookup(input);
    expect(result.results[0].retrieval).toEqual({ mode: 'snapshot_fallback', retrievedAt: bundle.retrievedAt });
    const offline = setup([], { snapshot, offline: true });
    expect((await offline.service.lookup({ mutations: [{ mutationId: 'm', gene: 'TP53', proteinChange: 'R175H' }] })).results[0].status).toBe('snapshot_miss');
    expect(offline.client.findVariants).not.toHaveBeenCalled();
    expect((await setup([], { client: s.client }).service.lookup(input)).status).toBe('unavailable');
  });
  it('handles partial batches without hiding provider failures', async () => {
    const s = setup();
    s.client.findVariants.mockRejectedValueOnce(new CivicError('PROVIDER_UNAVAILABLE', 'Unavailable'));
    const result = await s.service.lookup({ ...input, mutations: [input.mutations[0], { ...input.mutations[0], mutationId: 'm2', civicVariantId: variant.id }] });
    expect(result.status).toBe('partial');
    expect(result.results.map(r => r.status)).toEqual(['provider_unavailable', 'matched']);
  });
  it('overlaps at most three mutations and preserves order when requests finish out of order', async () => {
    const waiting = new Map();
    let active = 0, peak = 0;
    const repository = { resolve: vi.fn(mutation => new Promise(resolve => {
      peak = Math.max(peak, ++active);
      waiting.set(mutation.mutationId, () => {
        active--;
        resolve({ kind: 'variant_not_found', candidates: [] });
      });
    })) };
    const mutations = Array.from({ length: 5 }, (_, i) => ({ ...input.mutations[0], mutationId: `m${i}` }));
    const pending = createEvidenceService(repository).lookup({ ...input, mutations });
    expect(repository.resolve).toHaveBeenCalledTimes(3);
    waiting.get('m2')();
    await vi.waitFor(() => expect(waiting.has('m3')).toBe(true));
    waiting.get('m1')();
    await vi.waitFor(() => expect(waiting.has('m4')).toBe(true));
    for (const id of ['m4', 'm3', 'm0']) waiting.get(id)();
    expect((await pending).results.map(result => result.mutationId)).toEqual(mutations.map(m => m.mutationId));
    expect(peak).toBe(3);
  });
  it('shares duplicate lookups with the same run signal without sharing disease context', async () => {
    const s = setup();
    const signal = new globalThis.AbortController().signal;
    const [a, b] = await Promise.all([
      s.service.lookup(input, { signal }),
      s.service.lookup({ ...input, cancerType: { name: 'lung' } }, { signal }),
    ]);
    expect(s.client.findVariants).toHaveBeenCalledTimes(1);
    expect(s.client.getRecords).toHaveBeenCalledTimes(1);
    expect(a.results[0].status).toBe('matched');
    expect(b.results[0].status).toBe('context_only');
  });
  it('does not share cancellation between different runs', async () => {
    const s = setup();
    await Promise.all([
      s.repository.resolve(input.mutations[0], { signal: new globalThis.AbortController().signal }),
      s.repository.resolve(input.mutations[0], { signal: new globalThis.AbortController().signal }),
    ]);
    expect(s.client.findVariants).toHaveBeenCalledTimes(2);
  });
  it('stops queued mutations when the run is cancelled', async () => {
    const controller = new globalThis.AbortController();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const repository = { resolve: vi.fn(async () => {
      await gate;
      return { kind: 'variant_not_found', candidates: [] };
    }) };
    const mutations = Array.from({ length: 5 }, (_, i) => ({ ...input.mutations[0], mutationId: `m${i}` }));
    const pending = createEvidenceService(repository).lookup({ mutations }, { signal: controller.signal });
    const rejected = expect(pending).rejects.toThrow();
    controller.abort();
    release();
    await rejected;
    expect(repository.resolve).toHaveBeenCalledTimes(3);
  });
  it('validates HTTP requests and exposes machine-readable contracts', async () => {
    const app = createApp({ evidenceService: setup().service });
    const bad = await request(app).post('/api/v1/evidence/lookup').send({ mutations: [] });
    expect(bad.status).toBe(400);
    const good = await request(app).post('/api/v1/evidence/lookup').send(input);
    expect(good.body.data.results[0].status).toBe('matched');
    expect(good.body.requestId).toBeTruthy();
    const contract = await request(app).get('/api/v1/evidence/contracts');
    expect(contract.status).toBe(200);
    expect(contract.body.data.input.properties.mutations).toBeTruthy();
  });
});

describe('CIViC transport', () => {
  const make = fetchImpl => new CivicClient({ fetchImpl, intervalMs: 0, sleep: async () => {} });
  it('rejects HTTP-200 GraphQL errors including partial data', async () => {
    const client = make(async () => json({ data: { gene: null }, errors: [{ message: 'private details' }] }));
    await expect(client.findVariants({ gene: 'BRAF', name: 'V600E' })).rejects.toMatchObject({ code: 'PROVIDER_GRAPHQL_ERROR' });
  });
  it('paginates and sends variables without patient identifiers', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ data: { gene: { variants: { nodes: [variant], pageInfo: { hasNextPage: true, endCursor: 'next' } } } } }))
      .mockResolvedValueOnce(json({ data: { gene: { variants: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } }));
    expect(await make(fetcher).findVariants({ gene: 'BRAF', name: 'V600E' })).toEqual([variant]);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).variables.after).toBe('next');
  });
  it('retrieves independent evidence and assertion pages concurrently', async () => {
    const waiting = [];
    const fetcher = vi.fn((_url, options) => new Promise(resolve => {
      waiting.push(() => {
        const field = JSON.parse(options.body).query.includes('ClinicalAssertions') ? 'assertions' : 'evidenceItems';
        resolve(json({ data: { [field]: { nodes: [], pageInfo: { hasNextPage: false } } } }));
      });
    }));
    const pending = make(fetcher).getRecords(variant.id);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    waiting.forEach(release => release());
    expect(await pending).toEqual({ evidence: [], assertions: [] });
  });
  it('bounds retries and rejects repeated cursors', async () => {
    const fetcher = vi.fn(async () => json({}, 503));
    await expect(make(fetcher).request('query {}', {})).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
    expect(fetcher).toHaveBeenCalledTimes(3);
    const loop = make(async () => json({ data: { x: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 'same' } } } }));
    await expect(loop.paginate('query {}', {}, d => d.x)).rejects.toMatchObject({ code: 'PROVIDER_PAGINATION_ERROR' });
  });
});
