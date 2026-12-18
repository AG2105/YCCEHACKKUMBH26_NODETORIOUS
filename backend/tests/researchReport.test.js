import { describe, it, expect } from 'vitest';
import { summarizePaper, withLiteratureSummaries } from '../src/modules/literature/literature.summary.js';
import { buildOncologyReportPdf, oncologyReportLines } from '../src/modules/reports/pdfGenerator.js';
const paper = { pmid: '123', title: 'Synthetic EGFR research', url: 'https://pubmed.ncbi.nlm.nih.gov/123/', abstract: [{ label: 'OBJECTIVE', text: 'We studied EGFR L858R in lung adenocarcinoma.' }, { label: 'METHODS', text: 'We reviewed ten synthetic samples.' }, { label: 'RESULTS', text: 'An association was observed in this synthetic dataset.' }] };
describe('citation-backed literature summaries', () => {
  it('backs every extracted claim with an exact source passage and PMID', () => {
    const summary = summarizePaper(paper, { gene: 'EGFR', proteinChange: 'p.L858R', cancerType: 'lung adenocarcinoma' });
    expect(summary.claims).toHaveLength(3);
    for (const claim of summary.claims) for (const id of claim.citationIds) {
      const passage = summary.passages.find(p => p.id === id);
      expect(paper.abstract.some(part => part.text.includes(passage.quote))).toBe(true);
      expect(passage.sourceUrl).toBe(paper.url);
      expect(claim.text).toBe(passage.quote);
    }
    expect(summary.contextChecks.every(c => c.status === 'mentioned_in_abstract')).toBe(true);
  });
  it('does not invent mutation/cancer matches, methods, or findings when absent', () => {
    const summary = summarizePaper({ ...paper, abstract: [{ text: 'This review discusses cell biology.' }] }, { gene: 'BRAF', proteinChange: 'p.V600E', cancerType: 'breast cancer' });
    expect(summary.contextChecks.every(c => c.status === 'not_verified_in_abstract')).toBe(true);
    expect(summary.claims.some(c => c.category === 'Reported findings')).toBe(false);
    expect(summarizePaper({ ...paper, abstract: [] }).status).toBe('abstract_unavailable');
    expect(summarizePaper({ ...paper, retracted: true }).limitations.join(' ')).toContain('retracted');
  });
  it('preserves decimal measurements and protein notation in supporting sentences', () => {
    const text = 'EGFR p.L858R was associated with 1.5 months of follow-up.';
    const summary = summarizePaper({ ...paper, abstract: [{ label: 'RESULTS', text }] });
    expect(summary.claims.find(c => c.category === 'Reported findings').text).toBe(text);
  });
  it('recomputes summaries for existing stored literature and preserves provider outcomes', () => {
    const report = withLiteratureSummaries({ results: [{ status: 'complete', gene: 'EGFR', papers: [paper] }, { status: 'unavailable', papers: [] }] });
    expect(report.results[0].papers[0].summary.version).toBe('extractive-1');
    expect(report.results[1].status).toBe('unavailable');
  });
});
describe('shareable oncology PDF', () => {
  it('paginates all sections, preserves long text and includes clickable sources', () => {
    const literature = withLiteratureSummaries({ status: 'complete', results: [{ gene: 'EGFR', papers: [paper] }] });
    const payload = { result: { analysisId: 'synthetic', profileId: 'synthetic-profile', mutationOverview: { mutationCount: 100, genomeBuilds: ['GRCh38'] }, clinicalEvidence: { status: 'FAILED' }, pathways: { status: 'COMPLETED', data: { pathways: [{ name: 'Synthetic pathway', pathwayId: 'R-HSA-TEST', disruptionScore: null, metricDefinition: 'enrichment only' }] } }, cohortComparison: { status: 'COMPLETED', data: { metric: 'MEAN_JACCARD', comparisons: [{ cohortId: 'Synthetic cohort', value: 0.1 }] } } }, literature, mutations: { items: Array.from({ length: 100 }, (_, i) => ({ gene: `GENE${i}`, chromosome: '1', position: i + 1, referenceAllele: 'A', alternateAllele: 'G' })), pagination: { total: 120 } }, limitations: ['Synthetic research only'] };
    const pdf = buildOncologyReportPdf(payload).toString();
    expect(pdf).toContain('%PDF-1.4'); expect(pdf).toContain('%%EOF');
    expect((pdf.match(/\/Type \/Page /g) || []).length).toBeGreaterThan(2);
    expect(pdf).toContain('/Subtype /Link'); expect(pdf).toContain('/URI (https://pubmed.ncbi.nlm.nih.gov/123/)');
    expect(pdf).toContain('GENE99'); expect(pdf).toContain('Showing 100 of 120');
    expect(pdf).toContain('Synthetic pathway'); expect(pdf).toContain('Synthetic cohort');
    expect(oncologyReportLines(payload).some(l => l.text.includes('Supporting passage'))).toBe(true);
  });
  it('does not make unsafe links clickable and explicitly labels absent evidence', () => {
    const lines = oncologyReportLines({ result: { provenance: { sources: [{ database: 'Bad', url: 'javascript:alert(1)' }] } } });
    expect(lines.some(l => l.href?.startsWith('javascript:'))).toBe(false);
    expect(lines.some(l => l.text.includes('No PubMed search'))).toBe(true);
  });
});
