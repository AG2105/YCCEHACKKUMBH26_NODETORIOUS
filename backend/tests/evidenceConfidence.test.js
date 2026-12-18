import { describe, it, expect } from 'vitest';
import { withLiteratureSummaries } from '../src/modules/literature/literature.summary.js';
import { parseArticles } from '../src/integrations/pubmed/pubmed.client.js';
import { oncologyReportLines } from '../src/modules/reports/pdfGenerator.js';
const paper = { pmid: '123', publicationTypes: ['Randomized Controlled Trial'], integrity: { checked: true, notices: [] }, abstract: [{ label: 'RESULTS', text: 'EGFR L858R was studied in lung adenocarcinoma.' }] };
const context = { gene: 'EGFR', proteinChange: 'p.L858R', cancerType: 'lung adenocarcinoma' };
function assess(overrides = {}, group = context) {
  return withLiteratureSummaries({ results: [{ ...group, papers: [{ ...paper, ...overrides }] }] }).results[0].papers[0];
}
describe('explainable evidence confidence', () => {
  it('counts cited term checks without inventing an overall truth percentage', () => {
    const result = assess();
    expect(result.confidence.context).toMatchObject({ matched: 3, required: 3, provided: 3 });
    for (const check of result.confidence.context.checks) expect(check.citationIds.every(id => result.summary.passages.some(p => p.id === id))).toBe(true);
    expect(result.confidence.overall.code).toBe('context_aligned');
    expect(result.confidence).not.toHaveProperty('score');
    expect(result.confidence.consistency.status).toBe('not_assessed');
  });
  it('does not let clinical study metadata override retraction or concern flags', () => {
    expect(assess({ retracted: true }).confidence.overall.code).toBe('excluded_retracted');
    expect(assess({ integrity: { checked: true, notices: [{ type: 'ExpressionOfConcernIn', pmid: '456' }] } }).confidence.integrity.status).toBe('expression_of_concern');
    expect(assess({ integrity: { checked: true, notices: [{ type: 'ErratumIn' }] } }).confidence.overall.code).toBe('notice_review');
    expect(assess({ publicationTypes: ['Retraction Notice'] }).confidence.overall.code).toBe('notice_review');
  });
  it('keeps missing metadata and missing context distinct from negative findings', () => {
    const result = assess({ publicationTypes: [], integrity: undefined, abstract: [] }, { gene: 'EGFR' });
    expect(result.confidence.context).toMatchObject({ matched: 0, required: 3, provided: 1 });
    expect(result.confidence.integrity.status).toBe('not_fully_checked');
    expect(result.confidence.study.status).toBe('not_identified');
    expect(result.confidence.overall.code).toBe('insufficient_information');
  });
  it('does not count gene substrings or another protein position as matches', () => {
    const result = assess({ abstract: [{ text: 'HER2 and L858R2 were studied in lung adenocarcinoma.' }] }, { gene: 'ER', proteinChange: 'p.L858R', cancerType: 'lung adenocarcinoma' });
    expect(result.confidence.context.matched).toBe(1);
  });
  it('extracts linked notices from PubMed metadata and carries the assessment into report text', () => {
    const [parsed] = parseArticles('<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>123</PMID><Article><ArticleTitle>Test</ArticleTitle></Article><CommentsCorrectionsList><CommentsCorrections RefType="ExpressionOfConcernIn"><PMID>456</PMID></CommentsCorrections><CommentsCorrections RefType="ErratumIn"><PMID>789</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation></PubmedArticle></PubmedArticleSet>');
    expect(parsed.integrity).toMatchObject({ checked: true, notices: [{ type: 'ExpressionOfConcernIn', pmid: '456', url: 'https://pubmed.ncbi.nlm.nih.gov/456/' }, { type: 'ErratumIn', pmid: '789' }] });
    const literature = withLiteratureSummaries({ results: [{ ...context, papers: [paper] }] });
    const lines = oncologyReportLines({ literature });
    expect(lines.some(l => l.text.includes('Context coverage: 3/3'))).toBe(true);
    expect(lines.some(l => l.text.includes('probability that a claim is true'))).toBe(true);
  });
});
