import { useAnalysisModuleResultQuery } from '../../lib/query/hooks';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import LazyCytoscapeGraph from '../../components/charts/LazyCytoscapeGraph';

const reason = code => code.replaceAll('_', ' ');
const number = value => typeof value === 'number' ? value.toPrecision(4) : '—';

function Status({ title, stage }) {
  if (stage?.status === 'completed') return null;
  const status = stage?.status === 'prediction_unavailable' ? 'unavailable' : stage?.status;
  return <p role="status">{title} {status || 'unavailable'}{stage?.reasons?.length ? ` · ${stage.reasons.map(reason).join(', ')}` : ''}</p>;
}

function Spectrum({ title, spectrum, activities }) {
  const counts = spectrum?.data?.counts;
  const weights = activities?.data?.signatures?.map(row => [row.signatureId, row.attributedMutationCount])
    ?? Object.entries(activities?.data?.attributedCounts ?? {});
  return (
    <section className="panel compact-panel">
      <h2>{title}</h2>
      <Status title="Spectrum" stage={spectrum} />
      {counts && <LazyPlotlyChart data={[{x:Object.keys(counts), y:Object.values(counts), type:'bar'}]}
        layout={{height:260, title:{text:`Observed ${title}`}, yaxis:{title:{text:'Mutations'}}}} />}
      <Status title="Activity fit" stage={activities} />
      {weights.length > 0 && <LazyPlotlyChart
        data={[{x:weights.filter(([,v])=>v>0).map(([id])=>id),y:weights.filter(([,v])=>v>0).map(([,v])=>v),type:'bar'}]}
        layout={{height:260,title:{text:'Fitted signature activities'},yaxis:{title:{text:'Attributed mutations'}}}} />}
      {activities?.data?.qualityWarnings?.map(warning=><p key={warning}>{warning}</p>)}
    </section>
  );
}

function Pathways({ enrichment, network }) {
  const ranked = enrichment?.data?.pathways;
  const observed = network?.data?.observedGraphCoverage;
  const graph = network?.data?.graph;
  const associations = network?.data?.displayGraph;
  return (
    <section className="panel compact-panel">
      <h2>Reactome over-representation</h2>
      <Status title="Enrichment" stage={enrichment} />
      {ranked && <>
        <p>{enrichment.data.testedPathways} tested pathways · {enrichment.data.backgroundSize} background genes</p>
        <table><thead><tr><th>Pathway</th><th>Mutated genes</th><th>p</th><th>BH q</th></tr></thead>
          <tbody>{ranked.slice(0,25).map(row=><tr key={row.pathwayId}>
            <td><a href={`https://reactome.org/content/detail/${encodeURIComponent(row.pathwayId)}`}>{row.name}</a></td>
            <td>{row.affectedGenes.join(', ') || '—'}</td><td>{number(row.pValue)}</td><td>{number(row.qValue)}</td>
          </tr>)}</tbody></table>
      </>}
      <h3>Experimental STRING propagation</h3>
      <Status title="Propagation" stage={network} />
      {observed && <p>{observed.query_genes_in_graph} of {observed.query_genes} input genes in the {observed.nodes}-node panel graph · STRING {graph?.release} · {reason(network.data.status)}</p>}
      {associations?.nodes.length > 0 && <>
        <p>Dark green marks directly mutated genes. Amber marks propagated associations. Edges represent STRING associations.</p>
        <LazyCytoscapeGraph elements={[
          ...associations.nodes.map(gene=>({data:{id:gene.id,label:gene.id},classes:gene.direct?'direct':'associated'})),
          ...associations.edges.map(edge=>({data:edge})),
        ]} styleSheet={[
          {selector:'node.associated',style:{'background-color':'#b38431'}},
          {selector:'edge',style:{'target-arrow-shape':'none'}},
        ]}/>
      </>}
      {network?.data?.pathways?.filter(row=>row.rank!=null).slice(0,10).map(row=>
        <p key={row.pathwayId}><strong>{row.name}</strong> · {row.rankedGenes.map(gene=>
          `${gene.gene} (${gene.direct?'directly mutated':'propagated association'})`).join(', ')}</p>)}
    </section>
  );
}

export default function TumorResearchPanel({ analysis, section }) {
  const slot = (analysis?.slots || analysis?.modules || []).find(module=>module.moduleId==='tumorResearch');
  const query = useAnalysisModuleResultQuery(analysis?.analysisId,'tumorResearch',{enabled:slot?.status==='COMPLETED'});
  if (!slot) return section==='prediction' ? <p role="status">Prediction unavailable · This run has no validated research subtype analysis.</p> : null;
  if (slot.status!=='COMPLETED') return <p role="status">Tumour research {slot.status.toLowerCase()}{slot.skipReason ? ` · ${reason(slot.skipReason.toLowerCase())}` : ''}</p>;
  if (query.isPending) return <p role="status">Loading tumour research results…</p>;
  if (query.isError) return <p role="alert">Validated tumour research results could not be loaded.</p>;
  const stages=query.data?.result?.data?.stages;
  if (!stages) return <p role="status">Tumour research results unavailable.</p>;
  const prediction = stages.prediction;
  const score = prediction?.status==='completed' ? prediction.data : null;
  const predictionPanel = <section className="panel compact-panel">
    <h2>Conditional research subtype</h2>
    <Status title="Prediction" stage={prediction} />
    {score && <>
      <p>{score.predicted_class} · Basal probability {number(score.basal_probability)} · {score.model_version}</p>
      <details><summary>Exact model explanation</summary>
        <p>Calibrated logit {number(score.explanation?.calibrated_logit)}</p>
        <ol>{score.explanation?.stumps?.map((term,index)=><li key={index}>{term.feature} · {term.branch} · logit change {number(term.logit_increment)}</li>)}</ol>
      </details>
    </>}
  </section>;
  if(section==='prediction')return predictionPanel;
  if(section==='pathways')return <Pathways enrichment={stages.reactome_enrichment} network={stages.string_influence}/>;
  if(section==='signatures')return <>
    <Spectrum title="SBS96" spectrum={stages.sbs96_spectrum} activities={stages.sbs96_activities}/>
    <Spectrum title="ID83" spectrum={stages.id83_spectrum} activities={stages.id83_activities}/>
  </>;
  return predictionPanel;
}
