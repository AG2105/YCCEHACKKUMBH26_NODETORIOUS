import { useMemo } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAnalysisModuleResultQuery, useUserScope } from '../../lib/query/hooks';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
const format = value => typeof value === 'number' ? value.toFixed(4) : 'Unavailable';
export default function OncologyExplainabilityBoard() {
  const { analysisId } = useParams(), { analysis, profile } = useOutletContext() || {};
  const scope = useUserScope(), slots = analysis?.slots || analysis?.modules || [];
  const research = useAnalysisModuleResultQuery(analysisId, 'tumorResearch', { enabled: slots.some(s=>s.moduleId==='tumorResearch'&&s.status==='COMPLETED') });
  const evidence = useQuery({ queryKey:['oncology-evidence',scope,analysisId], queryFn:({signal})=>api(`/analyses/${analysisId}/clinical-evidence`,{signal}), enabled:slots.some(s=>s.moduleId==='clinicalEvidence'&&['COMPLETED','FAILED'].includes(s.status)), retry:false });
  const envelope = research.data?.result, stages = envelope?.data?.stages;
  const prediction = stages?.prediction, score = prediction?.status==='completed' ? prediction.data : null;
  const shap = score?.explanation?.shap;
  const ranked = useMemo(()=>(shap?.features || []).filter(row=>Math.abs(row.shapValue)>1e-12).sort((a,b)=>Math.abs(b.shapValue)-Math.abs(a.shapValue)),[shap]);
  const plotted = ranked.slice(0,15).reverse();
  const samples = profile?.sampleMetadata || [];
  return <section className="panel compact-panel page-stack" aria-label="Explainable oncology board">
    <header><div className="eyebrow">MODEL REASONING AND SOURCE EVIDENCE</div><h2>Explainable oncology board</h2><p>See what influenced the research model and which claims come from external evidence. Model attribution does not establish a biological cause or a treatment benefit.</p></header>
    <section className="panel compact-panel"><h3>What the source establishes</h3><p>File: {profile?.sourceFilename || 'Filename not recorded'} · Build: {profile?.genomeBuild || 'Unknown'} · Run: {analysisId}</p>
      {samples.map(sample=><p key={sample.sampleId}><strong>{sample.sampleId}</strong> · Somatic status: {sample.metadata?.med03?.somaticOnly === true ? 'Established by recorded source' : 'Not established by this source'}<br/>Source: {sample.metadata?.med03?.provenance || 'No explicit somatic declaration retained'} · Assay: {sample.sequencingType || 'Unknown'}</p>)}
    </section>
    <section className="panel compact-panel"><h3>Why the model predicted this</h3>
      {score ? <p>{score.predicted_class} · Basal model score {(score.basal_probability*100).toFixed(1)}% · Model {score.model_version}. Conditional research output; external clinical applicability is unvalidated.</p> : <p role="status">No supported subtype prediction to explain. {(prediction?.reasons || []).map(r=>r.replaceAll('_',' ')).join('; ') || 'No completed eligible model result exists for this run.'} This classifier requires its validated GRCh37 primary-breast METABRIC_173 panel domain. Evidence lookup and visualizers do not establish model eligibility.</p>}
      {shap?.status==='completed' ? <>
        <p><strong>{shap.method}</strong> · Units: {shap.output}</p><p>{shap.baseline}</p>
        <p>Reference score {format(shap.baseValue)} + feature contributions {format(ranked.reduce((sum,row)=>sum+row.shapValue,0))} = model score {format(shap.predictionValue)}. Additivity residual: {format(shap.additivityResidual)}.</p>
        <p>Positive values push toward Basal; negative values push toward Other, relative to the stated reference. These are log-odds contributions, not percentages.</p>
        {plotted.length ? <LazyPlotlyChart data={[{type:'bar',orientation:'h',x:plotted.map(row=>row.shapValue),y:plotted.map(row=>row.feature),marker:{color:plotted.map(row=>row.shapValue>0?'#287fd0':'#99b8d5')}}]} layout={{height:Math.max(300,plotted.length*28),xaxis:{title:{text:'SHAP contribution to calibrated log odds'}},margin:{l:200,r:20,t:20,b:60}}}/> : <p>No nonzero feature contributions relative to this reference.</p>}
        <details><summary>All SHAP values and observed inputs</summary><div className="table-scroll"><table className="case-table"><thead><tr><th>Feature</th><th>Input</th><th>Reference</th><th>SHAP value</th><th>Origin</th></tr></thead><tbody>{shap.features.map(row=><tr key={row.feature}><td>{row.feature}</td><td>{format(row.value)}</td><td>{format(row.referenceValue)}</td><td>{format(row.shapValue)}</td><td>{row.source}</td></tr>)}</tbody></table></div></details>
        <ul>{shap.limitations.map(note=><li key={note}>{note}</li>)}</ul>
      </> : score && <p role="status">SHAP unavailable: {shap?.reason?.replaceAll('_',' ') || 'This saved prediction predates SHAP. A new eligible analysis is needed.'} Existing exact tree contributions remain in the research report.</p>}
    </section>
    <section className="panel compact-panel"><h3>Evidence supporting interpretation</h3><p>{evidence.data ? `${evidence.data.clinicalEvidence?.length || 0} curated associations returned. Review mutation, cancer context, evidence level and original source together in Clinical evidence below.` : 'No curated evidence report is currently available for this run.'} Curated associations and PubMed papers are evidence records; SHAP values are explanations of model behavior.</p>
      {(evidence.data?.clinicalEvidence || []).slice(0,5).map(item=><article className="panel compact-panel" key={item.evidenceId}><h4>{item.evidenceType} · {item.evidenceDirection}</h4><p>{item.summary}</p><p>Cancer context: {item.cancerType || 'Not specified'} · Source level: {item.originalEvidenceLevel || 'Not supplied'} · Matched mutations: {item.molecularProfile?.mutationIds?.join(', ') || 'Not supplied'}</p>{/^https?:\/\//.test(item.sourceUrl || '')&&<a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceDatabase} original evidence</a>}</article>)}
      <a className="source-link" href="#visualizer-evidence">Read clinical evidence and cited papers</a>
      {!!envelope?.provenance?.sources?.length && <ul>{envelope.provenance.sources.filter(source=>/^https?:\/\//.test(source.url || '')).map((source,i)=><li key={i}><a href={source.url} target="_blank" rel="noreferrer">{source.database || 'Research source'} {source.datasetVersion || ''}</a></li>)}</ul>}
      {research.isError && <p role="status">Research result could not be loaded. No explanation was generated.</p>}{evidence.isError && <p role="status">Clinical evidence could not be loaded; this is not a finding of no evidence.</p>}
    </section>
  </section>;
}
