import { useMemo, useRef, useState } from 'react';
import SignatureRecoveryBenchmark from '../../components/SignatureRecoveryBenchmark';
import { useAnalysisModuleResultQuery } from '../../lib/query/hooks';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import LazyCytoscapeGraph from '../../components/charts/LazyCytoscapeGraph';

const reason = code => code?.replaceAll('_', ' ');
const number = value => typeof value === 'number' ? value.toPrecision(4) : '—';
const percent = value => typeof value === 'number' ? `${(value * 100).toFixed(2)}%` : '—';

function Details({ title, values }) {
  return <details style={{ marginTop: 14 }}><summary style={{ cursor: 'pointer', fontWeight: 500, padding: '6px 0' }}>{title}</summary><pre className="json-mini">{JSON.stringify(values, null, 2)}</pre></details>;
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

function StringNetworkCard({ result, network }) {
  const observed = result?.observedGraphCoverage;
  const graph = result?.graph;
  const rawNodes = useMemo(() => result?.displayGraph?.nodes ?? [], [result?.displayGraph?.nodes]);
  const rawEdges = useMemo(() => result?.displayGraph?.edges ?? [], [result?.displayGraph?.edges]);
  const baseMin = Number(graph?.confidence ?? 700);
  const [scope, setScope] = useState('focused');
  const [minScore, setMinScore] = useState(baseMin);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const cyRef = useRef(null);

  const normalizedEdges = useMemo(
    () => rawEdges.map(edge => ({
      ...edge,
      score: edge.weight <= 1 ? Math.round(edge.weight * 1000) : Math.round(edge.weight),
    })),
    [rawEdges],
  );

  const { nodes, edges, nodeMap } = useMemo(() => {
    const byId = new Map(rawNodes.map(n => [n.id, n]));
    const activeEdges = normalizedEdges.filter(e => e.score >= minScore);
    let keptIds = new Set();

    if (scope === 'full') {
      keptIds = new Set(rawNodes.map(n => n.id));
    } else {
      const directIds = rawNodes.filter(n => n.direct).map(n => n.id);
      directIds.forEach(id => keptIds.add(id));
      const directSet = new Set(directIds);
      const neighborWeight = new Map();
      for (const e of activeEdges) {
        if (directSet.has(e.source) && !directSet.has(e.target)) {
          neighborWeight.set(e.target, Math.max(neighborWeight.get(e.target) ?? 0, e.score));
        } else if (directSet.has(e.target) && !directSet.has(e.source)) {
          neighborWeight.set(e.source, Math.max(neighborWeight.get(e.source) ?? 0, e.score));
        }
      }
      const topNeighbors = [...neighborWeight.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 26)
        .map(([id]) => id);
      topNeighbors.forEach(id => keptIds.add(id));
    }

    const term = query.trim().toUpperCase();
    const visibleEdges = activeEdges.filter(e => keptIds.has(e.source) && keptIds.has(e.target));
    const degree = new Map();
    for (const e of visibleEdges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }

    const visibleNodes = rawNodes
      .filter(n => keptIds.has(n.id))
      .map(n => ({
        ...n,
        degree: degree.get(n.id) ?? 0,
        matched: Boolean(term) && n.id.toUpperCase().includes(term),
        propagatedScore: result?.propagatedScores?.[n.id] ?? null,
      }));
    return {
      nodes: visibleNodes,
      edges: visibleEdges,
      nodeMap: new Map(visibleNodes.map(n => [n.id, n])),
      rawById: byId,
    };
  }, [rawNodes, normalizedEdges, minScore, scope, query, result?.propagatedScores]);

  const directNodes = useMemo(
    () => rawNodes.filter(n => n.direct).sort((a, b) => a.id.localeCompare(b.id)),
    [rawNodes],
  );

  const focusedNode = selectedId && nodeMap.has(selectedId) ? nodeMap.get(selectedId) : null;
  const focusedPartners = useMemo(() => {
    if (!focusedNode) return [];
    return edges
      .filter(e => e.source === focusedNode.id || e.target === focusedNode.id)
      .map(e => {
        const partnerId = e.source === focusedNode.id ? e.target : e.source;
        return { id: partnerId, score: e.score, weight: e.weight, direct: Boolean(nodeMap.get(partnerId)?.direct) };
      })
      .sort((a, b) => b.score - a.score);
  }, [focusedNode, edges, nodeMap]);

  const elements = useMemo(() => {
    const partnerIds = new Set(focusedPartners.map(p => p.id));
    return [
      ...nodes.map(gene => {
        const classes = [gene.direct ? 'direct' : 'associated'];
        if (focusedNode?.id === gene.id) classes.push('focused');
        else if (focusedNode && !partnerIds.has(gene.id)) classes.push('dimmed');
        if (gene.matched) classes.push('matched');
        return {
          data: {
            id: gene.id,
            label: scope === 'full' && !gene.direct && !gene.matched && focusedNode?.id !== gene.id ? '' : gene.id,
            size: gene.direct ? 34 : Math.min(26, Math.max(15, 13 + gene.degree * 1.4)),
          },
          classes: classes.join(' '),
        };
      }),
      ...edges.map((edge, idx) => {
        const connected = focusedNode && (edge.source === focusedNode.id || edge.target === focusedNode.id);
        const classes = focusedNode ? (connected ? 'edge-active' : 'edge-dim') : '';
        return {
          data: { id: `${edge.source}-${edge.target}-${idx}`, source: edge.source, target: edge.target, weight: edge.weight, score: edge.score, relationship: '' },
          classes,
        };
      }),
    ];
  }, [nodes, edges, scope, focusedNode, focusedPartners]);

  const styleSheet = useMemo(() => [
    { selector: 'node', style: { width: 'data(size)', height: 'data(size)', 'border-width': 2, 'border-color': '#ffffff', 'font-weight': 500, 'font-size': scope === 'full' ? 9 : 11, color: '#1e3a5f', 'text-background-color': '#ffffff', 'text-background-opacity': 0.82, 'text-background-padding': 2, 'text-background-shape': 'roundrectangle' } },
    { selector: 'node.direct', style: { 'background-color': '#1d74d8', 'border-color': '#dbeeff', 'border-width': 3, 'font-weight': 700, color: '#10355d' } },
    { selector: 'node.associated', style: { 'background-color': '#d98a1c' } },
    { selector: 'node.matched', style: { 'border-color': '#10355d', 'border-width': 3.5 } },
    { selector: 'node.focused', style: { 'border-color': '#0f2f52', 'border-width': 4, 'z-index': 20 } },
    { selector: 'node.dimmed', style: { opacity: 0.22 } },
    { selector: 'edge', style: { 'target-arrow-shape': 'none', 'line-color': '#7ab3eb', width: 'mapData(weight, 0.7, 1, 1, 3.2)', opacity: scope === 'full' ? 'mapData(weight, 0.7, 1, 0.08, 0.45)' : 'mapData(weight, 0.7, 1, 0.22, 0.75)' } },
    { selector: 'edge.edge-active', style: { 'line-color': '#1d74d8', width: 2.8, opacity: 0.92, 'z-index': 10 } },
    { selector: 'edge.edge-dim', style: { opacity: 0.06 } },
  ], [scope]);

  const layout = useMemo(() => (
    scope === 'full'
      ? { name: 'cose', animate: false, numIter: 500, idealEdgeLength: 75, nodeRepulsion: 6000, padding: 28 }
      : { name: 'cose', animate: false, numIter: 700, idealEdgeLength: 105, nodeRepulsion: 12000, gravity: 0.25, padding: 38 }
  ), [scope]);

  const selectGene = id => {
    setSelectedId(prev => (prev === id ? '' : id));
    const cy = cyRef.current;
    if (!cy) return;
    if (!id || selectedId === id) {
      cy.fit(undefined, 36);
      return;
    }
    const target = cy.getElementById(id);
    if (target.length) {
      cy.animate({ center: { eles: target.closedNeighborhood() }, duration: 250 });
    }
  };

  return <section className="str-card">
    <div className="str-head">
      <div>
        <h3>Experimental STRING propagation</h3>
        <p className="str-sub">Protein–protein interaction neighborhood seeded from this sample&apos;s mutated genes.</p>
      </div>
      {result?.status && <span className="str-status-pill">{reason(result.status)}</span>}
    </div>
    <Status title="Propagation" stage={network} />
    {network?.reasons?.includes('explicit_network_opt_in_required') && (
      <p className="muted-note">To run STRING network propagation, launch a new analysis and check <strong>Include experimental STRING propagation</strong> on the <code>tumorResearch</code> card.</p>
    )}
    {observed && <div className="str-kpis">
      <div><strong>{observed.query_genes_in_graph} / {observed.query_genes}</strong><span>Mutated genes in graph</span></div>
      <div><strong>{observed.nodes}</strong><span>Panel nodes</span></div>
      <div><strong>{normalizedEdges.length}</strong><span>Associations</span></div>
      <div><strong>≥ {graph?.confidence ?? 700}</strong><span>Min STRING score</span></div>
      <div><strong>{graph?.release ?? '12.0'}</strong><span>STRING release</span></div>
    </div>}

    {rawNodes.length > 0 && <>
      <div className="str-toolbar">
        <div className="str-seg" role="group" aria-label="Network view scope">
          <button type="button" aria-pressed={scope === 'focused'} onClick={() => { setScope('focused'); setSelectedId(''); }}>Focused subnetwork</button>
          <button type="button" aria-pressed={scope === 'full'} onClick={() => { setScope('full'); setSelectedId(''); }}>Full {rawNodes.length}-node panel</button>
        </div>
        <label className="str-control">
          <span>Min score <strong>{minScore}</strong></span>
          <input type="range" min={baseMin} max={980} step={10} value={minScore} onChange={e => setMinScore(+e.target.value)} />
        </label>
        <input className="str-search" aria-label="Find gene in STRING graph" placeholder="Find gene (e.g. ERBB2)…" value={query} onChange={e => setQuery(e.target.value)} />
        <button type="button" className="button button-outline button-small" onClick={() => { setSelectedId(''); setQuery(''); cyRef.current?.fit(undefined, 36); }}>Reset view</button>
      </div>

      <div className="str-legend">
        <span><i className="str-dot str-dot-direct" /> Direct mutated gene</span>
        <span><i className="str-dot str-dot-assoc" /> Propagated neighbor</span>
        <span className="str-showing">Showing {nodes.length} nodes · {edges.length} edges{scope === 'focused' ? ' (top neighbors)' : ''}</span>
      </div>

      <div className="str-body">
        <div className="str-canvas">
          <LazyCytoscapeGraph
            cyRef={cyRef}
            elements={elements}
            styleSheet={styleSheet}
            layout={layout}
            height={460}
            onSelectNode={data => selectGene(data.id)}
          />
        </div>
        <aside className="str-inspector" aria-label="Gene inspector">
          {focusedNode ? <>
            <div className="str-inspector-head">
              <strong>{focusedNode.id}</strong>
              <span className={`str-tag ${focusedNode.direct ? 'str-tag-direct' : 'str-tag-assoc'}`}>
                {focusedNode.direct ? 'Direct mutation' : 'Propagated'}
              </span>
            </div>
            <dl className="str-dl">
              <div><dt>Degree</dt><dd>{focusedNode.degree}</dd></div>
              <div><dt>Propagation score</dt><dd>{number(focusedNode.propagatedScore)}</dd></div>
            </dl>
            <h4>Connected partners ({focusedPartners.length})</h4>
            {focusedPartners.length ? <ul className="str-partners">
              {focusedPartners.slice(0, 12).map(p => (
                <li key={p.id}>
                  <button type="button" onClick={() => selectGene(p.id)}>
                    <i className={`str-dot ${p.direct ? 'str-dot-direct' : 'str-dot-assoc'}`} />
                    <span>{p.id}</span>
                    <b>{p.score}</b>
                  </button>
                </li>
              ))}
            </ul> : <p className="muted-note">Isolated at score ≥ {minScore}.</p>}
            <button type="button" className="button button-outline button-small" onClick={() => selectGene('')}>Clear selection</button>
          </> : <>
            <h4>Mutated genes ({directNodes.length})</h4>
            <p className="muted-note">Click a gene pill or any node to inspect its propagation score and STRING partners.</p>
            <div className="str-gene-pills">
              {directNodes.map(gene => (
                <button key={gene.id} type="button" onClick={() => { if (scope === 'focused' && !nodeMap.has(gene.id)) setScope('full'); selectGene(gene.id); }}>
                  {gene.id}
                </button>
              ))}
            </div>
          </>}
        </aside>
      </div>

      <p className="str-scope-note">
        Restricted to the 204-gene assay panel and development controls. Off-graph or isolated mutated genes retain their own mass and cannot propagate.
      </p>

      <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', fontWeight: 500, padding: '6px 0' }}>STRING edge confidence ({edges.length} shown of {normalizedEdges.length} associations)</summary>
        <ResultsTable rows={edges} columns={[
          ['Gene',row=>row.source], ['Associated gene',row=>row.target], ['STRING score',row=>row.score], ['Edge weight',row=>number(row.weight)],
        ]} />
      </details>
    </>}
    {result?.warnings?.length > 0 && <details className="str-warnings"><summary>Graph notes &amp; warnings ({result.warnings.length})</summary><ul>{result.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
  </section>;
}

function Pathways({ enrichment, network }) {
  const ora = enrichment?.data;
  const result = network?.data;
  return <section className="panel compact-panel str-page">
    <div className="str-head">
      <div>
        <h2>Reactome over-representation</h2>
        <p className="str-sub">Hypergeometric enrichment with Benjamini–Hochberg FDR correction against the curated Reactome pathway library.</p>
      </div>
    </div>
    <Status title="Enrichment" stage={enrichment} />
    {ora?.pathways && <>
      <div className="str-kpis">
        <div><strong>{ora.testedPathways.toLocaleString()}</strong><span>Pathways tested</span></div>
        <div><strong>{ora.backgroundSize.toLocaleString()}</strong><span>Background genes</span></div>
        <div><strong>{ora.querySize}</strong><span>Query genes</span></div>
        <div><strong>{ora.backgroundMode}</strong><span>Background mode</span></div>
      </div>
      <ResultsTable rows={ora.pathways} columns={[
        ['Rank',(_,index)=>index+1], ['Pathway',row=>row.name],
        ['Reactome ID',row=><a href={`https://reactome.org/content/detail/${encodeURIComponent(row.pathwayId)}`}>{row.pathwayId}</a>],
        ['Overlap / size',row=>`${row.overlap} / ${row.pathwaySize}`], ['Direct mutated genes',row=>row.affectedGenes.join(', ') || '—'],
        ['p-value',row=>number(row.pValue)], ['BH q-value',row=>number(row.qValue)],
      ]} />
      <Details title="Reactome background and annotation diagnostics" values={Object.fromEntries(Object.entries(ora).filter(([key])=>key !== 'pathways'))} />
    </>}
    {ora?.geneMappings?.length > 0 && <section className="panel compact-panel"><h3>Source gene-to-pathway mappings</h3><p>{ora.mappingNote} Somatic status: {ora.somaticStatus}.</p><ResultsTable rows={ora.geneMappings} columns={[
      ['Pathway', row=><a href={`https://reactome.org/content/detail/${encodeURIComponent(row.pathwayId)}`}>{row.name}</a>], ['Supplied genes',row=>row.genes.join(', ')],
    ]}/></section>}
    {ora && !ora.pathways && <Details title="Reactome annotation diagnostics" values={ora} />}
    <StringNetworkCard result={result} network={network} />
    {result?.pathways && <div className="str-ranked-wrap">
      <h3>Propagated pathway ranking</h3>
      <ResultsTable rows={result.pathways} batchSize={10} columns={[
        ['Rank',row=>row.rank ?? '—'], ['Pathway',row=>`${row.name} (${row.pathwayId})`],
        ['Graph coverage',row=>`${row.networkMemberCount} / ${row.size}`], ['Excess mean score',row=>number(row.network?.excessMean)],
        ['Ranked genes and scores',row=><>
          {row.rankedGenes.map(gene=>`${gene.gene} ${number(gene.score)}${gene.direct ? ' (direct)' : ''}`).join(', ') || '—'}
          {row.network && <details><summary>Pathway score components</summary>
            <dl>{Object.entries(row.network).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{number(value)}</dd></div>)}</dl>
            <p>Direct overlap {row.directOverlap.join(', ') || '—'}</p>
          </details>}
        </>],
      ]} />
    </div>}
    {result?.attributions && <details style={{ marginTop: 14 }}><summary style={{ cursor: 'pointer', fontWeight: 500, padding: '6px 0' }}>Gene contributions to propagated scores</summary>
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
    {!score && prediction?.reasons?.length > 0 && (
      <p className="muted-note">
        This research classifier only scores <strong>GRCh37</strong> primary breast <strong>PANEL</strong> samples with verified <strong>METABRIC_173</strong> assay provenance and callable gene coverage, and abstains outside that domain to avoid unreliable subtype calls.
      </p>
    )}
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
