import { Component, lazy, Suspense } from 'react';
import OncologyExplainabilityBoard from './OncologyExplainabilityBoard';
import { useParams } from 'react-router-dom';
import { SkeletonBlock } from '../../components/common/StateViews';
const views = [
  ['signatures', 'Mutational signatures', lazy(() => import('./AnalysisSignaturesPage'))],
  ['pathways', 'Pathway networks', lazy(() => import('./AnalysisPathwaysPage'))],
  ['clones', 'Clone tree and resistance', lazy(() => import('./AnalysisClonesPage'))],
  ['tumour', '3D tumour', lazy(() => import('./AnalysisSimulatorPage'))],
  ['genome', 'Genome browser', lazy(() => import('./ProfileGenomePage'))],
  ['proteins', 'Protein structures', lazy(() => import('./ProfileProteinsPage'))],
  ['graph', 'Knowledge graph', lazy(() => import('./AnalysisKnowledgeGraphPage'))],
  ['evidence', 'Clinical evidence', lazy(() => import('./AnalysisEvidencePage'))],
];
class VisualiserBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="info-notice" role="status">This visualizer could not load. Other results remain available. <button className="button button-small" onClick={() => this.setState({ failed: false })}>Retry visualizer</button></div> : this.props.children;
  }
}
export default function AutomaticVisualisers() {
  const { analysisId } = useParams();
  return <section className="page-stack automatic-visualisers" aria-label="All visualizers">
    <header><h2>Your visualizers</h2><p>Every view opens automatically and updates as analysis finishes. Missing measurements or unavailable services are explained in the affected view.</p></header>
    <OncologyExplainabilityBoard />
    <nav className="automatic-visualiser-index" aria-label="Jump to visualizer">{views.map(([id,title])=><a key={id} className="source-link" href={`#visualizer-${id}`}>{title}</a>)}</nav>
    {views.map(([id,title,View])=><section className="panel compact-panel automatic-visualiser" id={`visualizer-${id}`} aria-label={`${title} visualizer`} key={id}>
      <h2>{title}</h2><VisualiserBoundary key={`${analysisId}:${id}`}><Suspense fallback={<SkeletonBlock height={260}/>}><View /></Suspense></VisualiserBoundary>
    </section>)}
  </section>;
}
