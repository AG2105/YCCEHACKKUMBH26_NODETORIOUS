// Synthetic only: never used by production lookup or fallback.
export const variant = { id: 1, name: 'V600E', link: '/variants/1', feature: { name: 'BRAF' }, variantAliases: ['Val600Glu'], hgvsDescriptions: [], deprecated: false };
export const record = {
  id: 101, link: '/evidence/101', status: 'ACCEPTED', significance: 'SENSITIVITYRESPONSE',
  variantOrigin: 'SOMATIC', therapyInteractionType: null,
  disease: { id: 1, name: 'melanoma', displayName: 'Melanoma', doid: '1909', diseaseAliases: [] },
  therapies: [{ id: 1, name: 'synthetic-drug', ncitId: null, therapyAliases: [] }],
  molecularProfile: { id: 1, name: 'BRAF V600E', link: '/molecular-profiles/1', isComplex: false, variants: [{ id: 1, name: 'V600E' }] },
  evidenceType: 'PREDICTIVE', evidenceLevel: 'B', evidenceDirection: 'SUPPORTS', evidenceRating: 3,
  description: 'Synthetic evidence for testing only.',
  source: { id: 1, title: 'Synthetic publication', sourceType: 'PUBMED', citationId: '123', sourceUrl: 'https://example.org/publication', link: '/sources/1', pmcId: null, ascoAbstractId: null, publicationYear: 2020, retracted: false },
};
export const input = { cancerType: { name: 'melanoma' }, mutations: [{ mutationId: 'm1', gene: 'BRAF', proteinChange: 'p.V600E' }] };
