import AutomaticVisualisers from './AutomaticVisualisers';
import { Link, useParams } from 'react-router-dom';
export default function AnalysisVisualisersPage() {
  const { analysisId, profileId } = useParams();
  const base = analysisId ? `/app/analyses/${analysisId}` : `/app/profiles/${profileId}`;
  const tools = [{name:'3D Tumour',to:'simulator',note:'Requires a supported clone result and measured inputs; simulation settings are hypothetical.'},{name:'Protein Structure',to:analysisId?'visualisers/proteins':'proteins',note:'Looks up reference proteins; it does not predict a mutant conformation.'},{name:'Genome Browser',to:analysisId?'visualisers/genome':'genome',note:'Inspect uploaded variant coordinates and tracks.'},{name:'Knowledge Graph',to:'knowledge-graph',note:'Inspect evidence and biological relationships.'}];
  if (analysisId) return <AutomaticVisualisers />;
  return <section className="panel compact-panel"><h1>Advanced exploration</h1><p>These tools are optional. Choose one explicitly; none is the default result for an uploaded sample.</p><div className="module-grid">{tools.map(tool=><article className="panel compact-panel" key={tool.name}><h2><Link className="source-link" to={`${base}/${tool.to}`}>{tool.name}</Link></h2><p>{tool.note}</p></article>)}</div></section>;
}
