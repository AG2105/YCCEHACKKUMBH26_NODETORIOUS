// Transparent metadata checks, not a probability of truth or clinical benefit.
const STUDY_TYPES = [
  'Randomized Controlled Trial', 'Controlled Clinical Trial', 'Clinical Trial, Phase III',
  'Clinical Trial, Phase II', 'Clinical Trial, Phase I', 'Clinical Trial',
  'Meta-Analysis', 'Systematic Review', 'Observational Study', 'Case Reports', 'Review', 'Preprint',
];
export function assessEvidenceConfidence(paper, summary) {
  const checks = ['Gene', 'Protein change', 'Cancer'].map(label => {
    const item = summary.contextChecks.find(c => c.label === label);
    const citationIds = (item?.citationIds || []).filter(id => summary.passages.some(p => p.id === id));
    const verified = item?.status === 'mentioned_in_abstract' && citationIds.length > 0;
    return { label, term: item?.searchedTerm || null, status: verified ? 'verified_mention' : item?.searchedTerm ? 'not_verified' : 'not_supplied', citationIds: verified ? citationIds : [] };
  });
  const matched = checks.filter(c => c.status === 'verified_mention').length;
  const types = paper.publicationTypes || [];
  const notices = paper.integrity?.notices || [];
  const retracted = paper.retracted === true || types.includes('Retracted Publication') || notices.some(n => n.type === 'RetractionIn');
  const concern = notices.some(n => n.type === 'ExpressionOfConcernIn');
  const correction = notices.some(n => ['ErratumIn', 'CorrectedandRepublishedIn', 'RetractedandRepublishedIn'].includes(n.type));
  const noticeOnly = types.some(t => ['Retraction of Publication', 'Retraction Notice', 'Expression of Concern', 'Published Erratum'].includes(t));
  const fullMetadata = paper.integrity?.checked === true;
  const studyTypes = STUDY_TYPES.filter(type => types.includes(type));
  const overall = retracted ? { code: 'excluded_retracted', label: 'Excluded: retracted publication' }
    : concern || correction || noticeOnly ? { code: 'notice_review', label: 'Publication notice: review required' }
    : summary.status !== 'available' ? { code: 'insufficient_information', label: 'Insufficient abstract information' }
    : matched === 3 ? { code: 'context_aligned', label: 'Context terms verified; appraisal needed' }
    : { code: 'context_review', label: 'Context review required' };
  return {
    version: 'evidence-confidence-1', overall,
    context: { matched, required: 3, provided: checks.filter(c => c.term).length, checks,
      explanation: 'Counts exact gene, protein-change, and cancer-term mentions in cited abstract passages. This does not establish treatment applicability or resolve synonyms.' },
    study: { status: studyTypes.length ? 'metadata_available' : 'not_identified', types: studyTypes,
      explanation: studyTypes.length ? 'Publication types supplied by PubMed; study quality, bias, sample size, and clinical relevance have not been appraised.' : 'No supported study-design type was supplied. Journal presence or citation count is not a quality grade.' },
    integrity: { status: retracted ? 'retracted' : concern ? 'expression_of_concern' : correction ? 'correction_notice' : noticeOnly ? 'notice_publication' : fullMetadata ? 'no_flags_reported' : 'not_fully_checked',
      notices, sourceUrl: `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`,
      explanation: retracted ? 'Retraction is flagged in the supplied metadata. Do not treat this publication as supporting evidence.'
        : concern ? 'An expression of concern is linked to this publication. Review the notice.'
        : correction ? 'A correction or republication notice is linked. Review its effect on the findings.'
        : noticeOnly ? 'This record is a publication notice, not an independently appraised study.'
        : fullMetadata ? 'No selected integrity flags were found in the returned PubMed metadata. This is not a guarantee of validity; metadata can change.'
        : 'Complete integrity-notice metadata was not saved for this record. Refresh PubMed to retrieve it; absence of a flag is not verified integrity.' },
    consistency: { status: 'not_assessed', explanation: 'Agreement across independent studies has not been evaluated. Multiple search hits may describe the same population or different treatments.' },
    limitations: ['Heuristic research assessment; not clinically validated or a probability that a claim is true.', 'No overall numeric truth score is calculated. Context coverage is a count of verifiable term checks only.'],
  };
}
