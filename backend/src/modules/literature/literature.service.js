import { PubMedClient } from '../../integrations/pubmed/pubmed.client.js';
import { ProviderError } from '../../clients/http.js';

const quote = value => `"${String(value).replace(/[^\p{L}\p{N} ._*+:/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)}"[Title/Abstract]`;
export function buildLiteratureQueries(profile, report = null) {
  const annotated = new Map((report?.annotationResults || []).flatMap(s => s.annotatedMutations || []).map(m => [m.mutationId, m]));
  const searches = new Map();
  for (const mutation of profile.mutations) {
    const enrichment = annotated.get(mutation.mutationId);
    const gene = mutation.gene || enrichment?.gene;
    if (!gene || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(gene)) continue;
    const proteinChange = mutation.proteinChange || enrichment?.proteinChange || null;
    const disease = report?.cancerType || profile.sampleMetadata?.find(s => s.sampleId === mutation.sampleId)?.cancerType || null;
    const query = [quote(gene), proteinChange ? quote(proteinChange.replace(/^p\./, '')) : null, disease ? quote(disease) : '(cancer[Title/Abstract] OR neoplasm[Title/Abstract])'].filter(Boolean).join(' AND ');
    if (!searches.has(query)) searches.set(query, { gene, proteinChange, cancerType: disease, query, scope: proteinChange ? 'variant_and_disease' : 'gene_and_disease', mutationIds: [] });
    searches.get(query).mutationIds.push(mutation.mutationId);
  }
  return [...searches.values()];
}
export function createLiteratureService({ client = new PubMedClient() } = {}) {
  return {
    async lookup(profile, report, { signal } = {}) {
      const searches = buildLiteratureQueries(profile, report), results = [];
      const deadline = globalThis.AbortSignal.timeout(45000);
      const combined = signal ? globalThis.AbortSignal.any([signal, deadline]) : deadline;
      for (const search of searches.slice(0, 5)) {
        signal?.throwIfAborted();
        try { results.push({ ...search, status: 'complete', ...await client.search(search.query, { signal: combined }) }); }
        catch (error) {
          signal?.throwIfAborted();
          if (!(error instanceof ProviderError)) throw error;
          results.push({ ...search, status: 'unavailable', total: null, papers: [], errorCode: error.code });
        }
      }
      const failed = results.filter(r => r.status === 'unavailable').length;
      return {
        schemaVersion: '1.0.0', source: 'PubMed', profileId: profile.profileId,
        status: !results.length ? 'not_searchable' : failed === results.length ? 'unavailable' : failed || searches.length > 5 ? 'partial' : 'complete',
        generatedAt: new Date().toISOString(), results, searchedGroups: results.length, omittedGroups: Math.max(0, searches.length - 5),
        limitations: ['Literature search results are not curated treatment evidence or clinical recommendations.', 'Gene-level searches are broader than variant matches. A search hit does not establish sensitivity or resistance.', 'Available abstracts are shown as published; no automated treatment claims are inferred. Results are limited to five papers per search and five distinct searches.'],
      };
    },
  };
}
