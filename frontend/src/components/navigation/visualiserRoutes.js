export const visualiserViews = [
  { id: 'tumour', label: '3D tumour', path: 'simulator', module: 'clonalEvolution' },
  { id: 'proteins', label: 'Protein structure', path: 'proteins' },
  { id: 'genome', label: 'Genome browser', path: 'genome' },
  { id: 'graph', label: 'Knowledge graph', path: 'knowledge-graph', module: 'knowledgeGraph' },
  { id: 'evolution', label: 'Clonal evolution', path: 'evolution', module: 'clonalEvolution' },
  { id: 'signatures', label: 'Mutational signatures', path: 'signatures', module: 'signatures' },
];
export const currentVisualiser = pathname => visualiserViews.find(view => pathname.endsWith(`/${view.path}`)) || visualiserViews[0];
export function visualiserUrl(view, { analysisId, profileId }) {
  if (analysisId) return `/app/analyses/${analysisId}/${['proteins', 'genome'].includes(view.path) ? 'visualisers/' : ''}${view.path}`;
  return `/app/profiles/${profileId}/${view.path}`;
}
