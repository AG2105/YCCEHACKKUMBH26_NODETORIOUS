import { useState } from 'react';
import SignatureRecoveryBenchmark from '../../components/SignatureRecoveryBenchmark';
import { useAnalysisModuleResultQuery } from '../../lib/query/hooks';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import LazyCytoscapeGraph from '../../components/charts/LazyCytoscapeGraph';

const reason = code => code?.replaceAll('_', ' ');
const number = value => typeof value === 'number' ? value.toPrecision(4) : '—';
const percent = value => typeof value === 'number' ? `${(value * 100).toFixed(2)}%` : '—';

function Details({ title, values }) {
  return <details><summary>{title}</summary><pre className="json-mini">{JSON.stringify(values, null, 2)}</pre></details>;
}

function ResultsTable({ columns, rows, batchSize = 25 }) {
  const [limit, setLimit] = useState(batchSize);
  return <>
    <div className="table-scroll"><table className="case-table">
      <thead><tr>{columns.map(([title])=><th key={title}>{title}</th>)}</tr></thead>
      <tbody>{rows.slice(0,limit).map((row,index)=><tr key={row.pathwayId ?? row.signatureId ?? index}>
        {columns.map(([title,display])=><td key={title}>{display(row,index)}</td>)}
      </tr>)}</tbody>
    </table></div>
    {limit < rows.length && <button type="button" className="button button-outline button-small"
      onClick={()=>setLimit(limit + batchSize)}>Show more ({limit} of {rows.length})</button>}
  </>;
}

function Status({ title, stage }) {
  if (stage?.status === 'completed') return null;
  const status = stage?.status === 'prediction_unavailable' ? 'unavailable' : stage?.status;
  return <p role="status">{title} {status || 'unavailable'}{stage?.reasons?.length ? ` · ${stage.reasons.map(reason).join(', ')}` : ''}</p>;
}

function Spectrum({ title, spectrum, activities }) {
  const counts = spectrum?.data?.counts;
  const fit = activities?.data;
  const weights = fit?.signatures ?? Object.entries(fit?.attributedCounts ?? {}).map(([signatureId, attributedMutationCount])=>({signatureId,attributedMutationCount}));
  const total = weights.reduce((sum,row)=>sum + row.attributedMutationCount,0);
  const ranked = [...weights].sort((a,b)=>b.attributedMutationCount - a.attributedMutationCount);
  const active = ranked.filter(row=>row.attributedMutationCount > 0);
  const bootstrap = fit?.exposureUncertainty;
  const intervalRows = bootstrap ? ranked.filter(row=>row.attributedMutationCount > 0 || bootstrap.signatures[row.signatureId]?.stability > 0) : [];
  const exposure = row => row.exposure ?? (total > 0 ? row.attributedMutationCount / total : null);
  const intervals = intervalRows.map(row=>bootstrap.signatures[row.signatureId]);
  const reconstructed = fit?.reconstruction?.sbs96;
  const rejected = spectrum?.data?.rejected;
  return <section className="panel compact-panel">
    <h2>{title}</h2>
    <Status title="Spectrum" stage={spectrum} />
    {counts && <>
      <p>{spectrum.data.accepted.toLocaleString()} classified mutations · {Array.isArray(rejected) ? rejected.length : rejected} rejected
        {spectrum.data.non_sbs !== undefined ? ` · ${spectrum.data.non_sbs.toLocaleString()} non-SBS calls` : ''}</p>
      <LazyPlotlyChart data={[
        {x:Object.keys(counts),y:Object.values(counts),type:'bar',name:'Observed'},
        ...(reconstructed ? [{x:Object.keys(counts),y:Object.keys(counts).map(channel=>reconstructed[channel]),type:'scatter',mode:'lines',name:'Fitted'}] : []),
      ]} layout={{height:260,title:{text:`Observed ${title}`},yaxis:{title:{text:'Mutations'}}}} />
      {Array.isArray(rejected) && rejected.length > 0 && <Details title="Rejected indel diagnostics" values={rejected} />}
    </>}
    <Status title="Activity fit" stage={activities} />
    {fit && <>
      <p>Research fit · {fit.fittingMethod ?? 'Fitting method unavailable'} · {fit.referenceVersion ?? fit.reference}</p>
      <p>Reconstruction cosine {number(fit.reconstruction?.cosineSimilarity ?? fit.reconstructionCosine)} · Residual error {number(fit.reconstruction?.error ?? fit.error)}</p>
      {active.length > 0 && <LazyPlotlyChart data={[{x:active.map(row=>row.signatureId),y:active.map(row=>row.attributedMutationCount),type:'bar'}]}
        layout={{height:260,title:{text:'Fitted signature activities'},yaxis:{title:{text:'Attributed mutations'}}}} />}
      {intervalRows.length > 0 && <>
        <p>{number(100*bootstrap.confidenceLevel)}% exposure intervals · {bootstrap.resamples} multinomial resamples · seed {bootstrap.seed} · {bootstrap.fittingMethod}</p>
        <p>Stability is the share of resamples where a signature had positive exposure.</p>
        <LazyPlotlyChart data={[
          {x:intervalRows.map(row=>row.signatureId),y:intervalRows.map(exposure),type:'scatter',mode:'markers',name:'Fitted exposure'},
          {x:intervalRows.map(row=>row.signatureId),y:intervals.map(row=>(row.lower+row.upper)/2),type:'scatter',mode:'markers',
            name:'95% exposure interval',marker:{size:0.1},error_y:{type:'data',array:intervals.map(row=>(row.upper-row.lower)/2),visible:true}},
        ]} layout={{height:270,title:{text:'Signature exposure intervals'},yaxis:{title:{text:'Exposure share'},tickformat:'.0%',range:[0,1.02]}}} />
      </>}
      <details><summary>Signature weights ({active.length} active of {weights.length})</summary>
        <ResultsTable rows={ranked} columns={[
          ['Signature',row=>row.signatureId],
          ['Attributed mutations',row=>number(row.attributedMutationCount)],
          ['Exposure weight',row=>percent(exposure(row))],
          ...(bootstrap ? [
            ['95% exposure interval',row=>{
              const interval = bootstrap.signatures[row.signatureId];
              return interval ? `${percent(interval.lower)} to ${percent(interval.upper)}` : '—';
            }],
            ['Stability',row=>percent(bootstrap.signatures[row.signatureId]?.stability)],
          ] : []),
        ]} />
      </details>
      {!bootstrap && <p>{fit.exposureUncertaintyWarning ?? 'Exposure uncertainty intervals are unavailable.'}</p>}
      {fit.qualityWarnings?.map(warning=><p key={warning}>{warning}</p>)}
      <Details title="Signature reference details" values={{genomeBuild:fit.genomeBuild,modelVersion:fit.modelVersion,referenceSHA256:fit.sha256 ?? fit.reference_sha256,mutationCount:fit.mutationCount}} />
    </>}
  </section>;
}

function Pathways({ enrichment, network }) {
  const ora = enrichment?.data;
  const result = network?.data;
  const observed = result?.observedGraphCoverage;
  const graph = result?.graph;
  const associations = result?.displayGraph;
  return <section className="panel compact-panel">
    <h2>Reactome over-representation</h2>
    <Status title="Enrichment" stage={enrichment} />
    {ora?.pathways && <>
      <p>{ora.testedPathways} tested pathways · {ora.backgroundSize} background genes</p>
      <p>{ora.method} · {ora.backgroundMode} background · {ora.querySize} tested query genes</p>
      <ResultsTable rows={ora.pathways} columns={[
        ['Rank',(_,index)=>index+1], ['Pathway',row=>row.name],
        ['Reactome ID',row=><a href={`https://reactome.org/content/detail/${encodeURIComponent(row.pathwayId)}`}>{row.pathwayId}</a>],
        ['Overlap / size',row=>`${row.overlap} / ${row.pathwaySize}`], ['Direct mutated genes',row=>row.affectedGenes.join(', ') || '—'],
        ['p-value',row=>number(row.pValue)], ['BH q-value',row=>number(row.qValue)],
      ]} />
      <Details title="Reactome background and annotation diagnostics" values={Object.fromEntries(Object.entries(ora).filter(([key])=>key !== 'pathways'))} />
    </>}
    {ora && !ora.pathways && <Details title="Reactome annotation diagnostics" values={ora} />}
    <h3>Experimental STRING propagation</h3>
    <Status title="Propagation" stage={network} />
    {observed && <p>{observed.query_genes_in_graph} of {observed.query_genes} input genes in the {observed.nodes}-node panel graph · STRING {graph?.release} · {reason(result.status)}</p>}
    {graph && <p>Minimum STRING evidence score {graph.confidence} / 1000 · {graph.weighted ? 'Confidence-weighted edges' : 'Unweighted edges'}</p>}
    {result?.warnings?.map(warning=><p key={warning}>{warning}</p>)}
    {associations?.nodes.length > 0 && <>
      <p>Dark green marks directly mutated genes. Amber marks propagated associations. Edge opacity follows STRING weight.</p>
      <LazyCytoscapeGraph elements={[
        ...associations.nodes.map(gene=>({data:{id:gene.id,label:gene.id},classes:gene.direct?'direct':'associated'})),
        ...associations.edges.map(edge=>({data:{...edge,relationship:''}})),
      ]} styleSheet={[
        {selector:'node.associated',style:{'background-color':'#b38431'}},
        {selector:'edge',style:{'target-arrow-shape':'none',opacity:'mapData(weight, 0, 1, 0.15, 0.85)'}},
      ]}/>
      <details><summary>STRING edge confidence ({associations.edges.length} associations)</summary>
        <ResultsTable rows={associations.edges} columns={[
          ['Gene',row=>row.source], ['Associated gene',row=>row.target], ['Edge weight',row=>number(row.weight)],
        ]} />
      </details>
    </>}
    {result?.pathways && <ResultsTable rows={result.pathways} batchSize={10} columns={[
      ['Rank',row=>row.rank ?? '—'], ['Pathway',row=>`${row.name} (${row.pathwayId})`],
      ['Graph coverage',row=>`${row.networkMemberCount} / ${row.size}`], ['Excess mean score',row=>number(row.network?.excessMean)],
      ['Ranked genes and scores',row=><>
        {row.rankedGenes.map(gene=>`${gene.gene} ${number(gene.score)}${gene.direct ? ' (direct)' : ''}`).join(', ') || '—'}
        {row.network && <details><summary>Pathway score components</summary>
          <dl>{Object.entries(row.network).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{number(value)}</dd></div>)}</dl>
          <p>Direct overlap {row.directOverlap.join(', ') || '—'}</p>
        </details>}
      </>],
    ]} />}
    {result?.attributions && <details><summary>Gene contributions to propagated scores</summary>
      {Object.entries(result.attributions).map(([gene,attribution])=><div key={gene}>
        <p><strong>{gene}</strong> · Propagated score {number(result.propagatedScores?.[gene])} · {reason(attribution.status)}</p>
        <ul>{attribution.sources.map(source=><li key={source.gene}>{source.gene} · {number(source.score)}</li>)}</ul>
        {attribution.otherSourceScore !== undefined && <p>Other source contribution {number(attribution.otherSourceScore)}</p>}
      </div>)}
    </details>}
    {result && <Details title="STRING parameters, gene scores and diagnostics" values={Object.fromEntries(Object.entries(result).filter(([key])=>!['pathways','displayGraph','attributions'].includes(key)))} />}
  </section>;
}

function Prediction({ prediction, context }) {
  const score = prediction?.status === 'completed' ? prediction.data : null;
  return <section className="panel compact-panel">
    <h2>Conditional research subtype</h2>
    {context?.syntheticFixture && <p>Synthetic fixture</p>}
    <Status title="Prediction" stage={prediction} />
    {!score && context?.model_version && <p>Model {context.model_version}</p>}
    {!score && context?.incompatibility && <Details title="Applicability diagnostics" values={context.incompatibility} />}
    {score && <>
      <p>{score.predicted_class} · Basal probability {percent(score.basal_probability)} · Classification threshold {percent(score.threshold)} · Model {score.model_version}</p>
      <p>Applicability {reason(score.applicability)}{prediction.reasons.map(code=>` · ${reason(code)}`)}</p>
      {score.explanation && <details><summary>Exact model explanation</summary>
        <p>Calibrated logit {number(score.explanation.calibrated_logit)} · Intercept {number(score.explanation.intercept)} · Calibration offset {number(score.explanation.calibration_offset)}</p>
        <p>Counterfactual {score.explanation.counterfactual_status}</p>
        <ResultsTable rows={score.explanation.stumps ?? []} columns={[
          ['Feature',row=>row.feature], ['Source',row=>row.source], ['Raw value',row=>number(row.raw_value)],
          ['Standardized value',row=>number(row.standardized_value)], ['Split threshold',row=>number(row.threshold)],
          ['Branch',row=>row.branch], ['Logit contribution',row=>number(row.logit_increment)],
        ]} />
      </details>}
      <Details title="Prediction inputs and diagnostics" values={{artifactSHA256:score.artifact_sha256,features:Object.fromEntries((score.feature_order ?? []).map((feature,index)=>[feature,score.features?.[index]])),diagnostics:score.diagnostics}} />
    </>}
  </section>;
}

export default function TumorResearchPanel({ analysis, section }) {
  const slot = (analysis?.slots || analysis?.modules || []).find(module=>module.moduleId==='tumorResearch');
  const query = useAnalysisModuleResultQuery(analysis?.analysisId,'tumorResearch',{enabled:slot?.status==='COMPLETED'});
  if (!slot) return section==='prediction' ? <p role="status">Prediction unavailable · This run has no validated research subtype analysis.</p> : null;
  if (slot.status!=='COMPLETED') return <p role="status">Tumour research {slot.status.toLowerCase()}{slot.skipReason ? ` · ${reason(slot.skipReason.toLowerCase())}` : ''}</p>;
  if (query.isPending) return <p role="status">Loading tumour research results…</p>;
  if (query.isError) return <p role="alert">Validated tumour research results could not be loaded.</p>;
  const envelope = query.data?.result;
  const {stages,input,...runDetails} = envelope?.data ?? {};
  if (!stages) return <p role="status">Tumour research results unavailable.</p>;
  const synthetic = input?.predictionContext?.syntheticFixture === true;
  if (section==='pathways') return <>
    {synthetic && <p>Synthetic fixture</p>}
    <Pathways enrichment={stages.reactome_enrichment} network={stages.string_influence} />
  </>;
  if (section==='signatures') return <>
    {synthetic && <p>Synthetic fixture</p>}
    <Spectrum title="SBS96" spectrum={stages.sbs96_spectrum} activities={stages.sbs96_activities} />
    <Spectrum title="ID83" spectrum={stages.id83_spectrum} activities={stages.id83_activities} />
    <SignatureRecoveryBenchmark defaultBuild={runDetails.genomeBuild || 'GRCh38'} />
  </>;
  return <>
    <Prediction prediction={stages.prediction} context={input?.predictionContext} />
    {!section && <Details title="Tumour research run details" values={{
      ...runDetails, input, provenance:envelope.provenance, warnings:envelope.warnings,
      startedAt:envelope.startedAt, completedAt:envelope.completedAt, durationMs:envelope.durationMs,
    }} />}
  </>;
}
