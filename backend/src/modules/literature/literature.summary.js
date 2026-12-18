import { assessEvidenceConfidence } from './literature.confidence.js';
import { createHash } from 'node:crypto';

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const sentences = value => [...segmenter.segment(String(value || ''))].map(s => s.segment.trim()).filter(Boolean);
// Extractive summaries preserve source wording; they do not infer clinical claims.
export function summarizePaper(paper, context = {}) {
  const passages = (paper.abstract || []).flatMap((part, index) => sentences(part.text).map((quote, ordinal) => ({
    id: `pmid-${paper.pmid}-abstract-${index + 1}-${ordinal + 1}`, pmid: paper.pmid,
    section: part.label || 'Abstract', quote, sourceUrl: `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`,
  })));
  const claims = [];
  const select = (category, pattern, fallback = false) => {
    const passage = passages.find(p => pattern.test(p.section)) || (fallback ? passages[0] : null);
    if (passage) claims.push({ category, text: passage.quote, citationIds: [passage.id] });
  };
  select('What was studied', /background|objective|purpose|aim/i, true);
  select('Study methods', /method|design|patient|material/i);
  select('Reported findings', /result|finding/i);
  select('Authors’ conclusion', /conclusion|interpretation/i);
  if (!claims.some(c => c.category === 'Reported findings')) {
    const passage = passages.find(p => /\b(found|observed|associated|showed|results|response|survival)\b/i.test(p.quote));
    if (passage) claims.push({ category: 'Reported findings', text: passage.quote, citationIds: [passage.id] });
  }
  const mention = (label, value, alternatives = []) => {
    if (!value) return { label, searchedTerm: null, status: 'not_specified', citationIds: [] };
    const terms = [value, ...alternatives].map(s => s.toLowerCase());
    const match = passages.find(p => terms.some(term => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-z0-9_-])${escaped}($|[^a-z0-9_-])`, 'i').test(p.quote);
    }));
    return { label, searchedTerm: value, status: match ? 'mentioned_in_abstract' : 'not_verified_in_abstract', citationIds: match ? [match.id] : [] };
  };
  const contextChecks = [mention('Gene', context.gene), mention('Protein change', context.proteinChange, context.proteinChange ? [context.proteinChange.replace(/^p\./, '')] : []), mention('Cancer', context.cancerType)];
  const used = new Set([...claims.flatMap(c => c.citationIds), ...contextChecks.flatMap(c => c.citationIds)]);
  return {
    version: 'extractive-1', mode: 'source_excerpts', status: passages.length ? 'available' : 'abstract_unavailable',
    sourceHash: createHash('sha256').update(JSON.stringify(paper.abstract || [])).digest('hex'),
    claims, contextChecks, passages: passages.filter(p => used.has(p.id)),
    limitations: [
      'Selected excerpts from the available abstract, not a full-text review or a treatment recommendation.',
      'Term mentions do not establish variant equivalence, patient eligibility, clinical applicability, or causation.',
      ...(!claims.some(c => c.category === 'Study methods') ? ['Study methods were not identified in a labeled abstract section.'] : []),
      ...(!claims.some(c => c.category === 'Reported findings') ? ['A findings passage was not identified; no finding has been invented.'] : []),
      ...(paper.retracted ? ['This publication is marked retracted. Do not treat it as supporting evidence.'] : []),
    ],
  };
}
export function withLiteratureSummaries(report) {
  if (!report) return null;
  return { ...report, summaryVersion: 'extractive-1', results: (report.results || []).map(group => ({
    ...group, papers: (group.papers || []).map(paper => {
      const summary = summarizePaper(paper, group);
      return { ...paper, summary, confidence: assessEvidenceConfidence(paper, summary) };
    }),
  })) };
}
