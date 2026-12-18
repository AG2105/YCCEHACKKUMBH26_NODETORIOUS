import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { GitBranch } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Badge, Empty } from '../../components/ui';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import LazyCytoscapeGraph from '../../components/charts/LazyCytoscapeGraph';
import {
  ProvenancePanel,
  ResultHeader,
  ResultStateGate,
  UncertaintyNotice,
} from '../../components/science/ScientificPrimitives';
import { resolveModuleResultState } from '../../features/science/resultResolver';
import { resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';
import { useAnalysisModuleResultQuery, useCapabilitiesQuery, useProfileMutationsQuery } from '../../lib/query/hooks';

import { buildClonalTreeElements } from '../../features/science/chartTransforms';

function JointDiagnostics({ analysisId, clones, trees, hasStoredDiagnostics }) {
  const report = useMutation({mutationFn:()=>api(`/analyses/${analysisId}/results/clonalEvolution/joint-report`,{method:'POST'})});
  const data = report.data;
  return <section className="panel compact-panel">
    <h2>Joint clonality diagnostics</h2>
    {!data && <button type="button" className="button button-outline button-small" disabled={report.isPending} onClick={()=>report.mutate()}>
      {report.isPending ? 'Computing joint diagnostics…' : 'Compute joint diagnostics'}
    </button>}
    {report.isError && <p role="alert">{report.error.message}</p>}
    {data && <>
      {!hasStoredDiagnostics && <>
      <p>Focus sample {data.focusSampleId} · Conditional inference · {data.truncated ? 'Topology enumeration truncated' : 'Topology enumeration complete'}</p>
      <div className="table-scroll"><table className="case-table" aria-label="Joint sample prevalence and intervals">
        <thead><tr><th>Clone</th><th>Sample</th><th>Mean CCF</th><th>Conditional 95% interval</th></tr></thead>
        <tbody>{data.prevalences.flatMap((values,index)=>values.map((value,sampleIndex)=><tr key={`${index}-${sampleIndex}`}>
          <td>{clones[index]?.cloneId}</td><td>{data.sampleIds[sampleIndex]}</td><td>{value?.toFixed(3) ?? 'Unavailable'}</td>
          <td>{data.intervals[index]?.[0]?.[sampleIndex]?.toFixed(3) ?? '—'} to {data.intervals[index]?.[1]?.[sampleIndex]?.toFixed(3) ?? '—'}</td>
        </tr>))}</tbody>
      </table></div>
      {(data.topologyConditionalSupport.length > 0) && <details><summary>Conditional topology support</summary><ul>
        {data.topologyConditionalSupport.map((support,index)=><li key={index}>{trees[index]?.treeId ?? `Tree ${index+1}`} · {supportLabel(support)}</li>)}
      </ul></details>}
      </>}
      {data.multiplicityWeighting && <p>{data.multiplicityWeighting}</p>}
      <details><summary>Per-mutation joint observations and multiplicity weights</summary><pre className="json-mini">{JSON.stringify(data.observations,null,2)}</pre></details>
      <p>Clinical validation {data.clinicalValidation ? 'available' : 'unavailable'}</p>
    </>}
  </section>;
}

const supportLabel = value => typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : 'Unavailable';

const REJECTION_LABELS = {
  parentPrevalenceEdges: 'Edges excluded by parent prevalence',
  childSumsOrExclusiveFractions: 'Trees rejected by child sums or exclusive fractions',
  rootMass: 'Trees rejected by total root prevalence',
  cycles: 'Cyclic candidates rejected',
};

function TreeEvidence({ diagnostics }) {
  const hasCounts = diagnostics.prevalences.some(row => row.observedMutations !== undefined);
  return <section className="panel compact-panel">
    <h2>Prevalence and tree feasibility by sample</h2>
    <p>Focus sample {diagnostics.focusSampleId} · {diagnostics.enumerationTruncated
      ? 'Search truncated. Additional candidate trees may exist.'
      : 'Candidate search complete within the reported CCF bounds.'}</p>
    <div className="table-scroll"><table className="case-table" aria-label="Per-sample clone prevalence">
      <thead><tr><th>Clone</th><th>Sample</th><th>CCF</th><th>Conditional 95% interval</th>
        {hasCounts && <th>Observed / missing mutations</th>}</tr></thead>
      <tbody>{diagnostics.prevalences.map(row => <tr key={JSON.stringify([row.cloneId, row.sampleId])}>
        <td>{row.cloneId}</td><td>{row.sampleId}</td><td>{row.cellularPrevalence?.toFixed(3) ?? 'Unavailable'}</td>
        <td>{row.interval?.map(value => value.toFixed(3)).join(' to ') ?? 'Unavailable'}</td>
        {hasCounts && <td>{row.observedMutations ?? '—'} / {row.missingMutations ?? '—'}</td>}
      </tr>)}</tbody>
    </table></div>
    <p>Conditional support is the share of modeled read-count draws satisfying a tree’s constraints in every sample. Cluster membership, purity, and copy number are held fixed.</p>
    {Object.keys(diagnostics.rejections).length > 0 && <details>
      <summary>Why candidates were rejected</summary>
      <ul>{Object.entries(diagnostics.rejections).map(([reason, count]) => <li key={reason}>{REJECTION_LABELS[reason]} · {count}</li>)}</ul>
    </details>}
  </section>;
}

function CloneInputs({ profile, inputs, clones }) {
  const [page,setPage] = useState(1);
  const variants = useProfileMutationsQuery(profile.profileId,{page,limit:50});
  const cloneByMutation = new Map(clones.flatMap(clone=>clone.mutationIds.map(id=>[id,clone.cloneId])));
  const samples = new Map((profile.sampleMetadata ?? []).map(sample=>[sample.sampleId,sample]));
  const total = variants.data?.pagination.total;
  return <section className="panel compact-panel">
    <h2>Clonality inputs</h2>
    {[...samples.values()].map(sample=><p key={sample.sampleId}>{sample.sampleId} · Tumour purity {inputs?.tumourPurity ?? sample.tumourPurity ?? 'unavailable'}</p>)}
    <p>Variant measurements and clone assignments for this analysis. <Link to={`/app/profiles/${profile.profileId}/quality`}>Copy-number segments and profile provenance</Link></p>
    {variants.isPending && <p role="status">Loading mutation inputs…</p>}
    {variants.isError && <p role="alert">Mutation inputs unavailable.</p>}
    {variants.data && <>
      <div className="table-scroll"><table className="case-table" aria-label="Clonality mutation inputs">
        <thead><tr><th>Sample</th><th>Variant</th><th>Clone</th><th>VAF</th><th>Alternate / total reads</th><th>Total / minor CN</th><th>Supplied multiplicity</th></tr></thead>
        <tbody>{variants.data.items.map(row=>{
          const options = samples.get(row.sampleId)?.metadata?.clonality;
          const multiplicity = inputs?.mutationMultiplicities?.[row.mutationId] ?? inputs?.mutationMultiplicity ?? options?.mutationMultiplicities?.[row.mutationId];
          const measurements = { ...row, ...inputs?.mutationInputs?.[row.mutationId] };
          return <tr key={row.mutationId}>
            <td>{row.sampleId}</td><td>{row.gene ?? '—'} · {row.chromosome}:{row.position} {row.referenceAllele}→{row.alternateAllele}</td>
            <td>{cloneByMutation.get(row.mutationId) ?? '—'}</td><td>{measurements.vaf?.toFixed(4) ?? '—'}</td>
            <td>{measurements.alternateReadCount ?? '—'} / {measurements.totalReadDepth ?? '—'}</td><td>{measurements.totalCopyNumber ?? '—'} / {measurements.minorCopyNumber ?? '—'}</td>
            <td>{multiplicity ?? '—'}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {total > 50 && <div className="page-actions">
        <button type="button" className="button button-outline button-small" disabled={page===1} onClick={()=>setPage(page-1)}>Previous variants</button>
        <span>Page {page} of {Math.ceil(total/50)}</span>
        <button type="button" className="button button-outline button-small" disabled={page*50>=total} onClick={()=>setPage(page+1)}>Next variants</button>
      </div>}
    </>}
    {inputs && Object.keys(inputs).length > 0 && <details><summary>Clonality run settings</summary><pre className="json-mini">{JSON.stringify(inputs,null,2)}</pre></details>}
  </section>;
}

export function EvolutionResultView({ data, envelope, profile, analysisId }) {
  const clones = useMemo(() => data?.clones || [], [data]);
  const [treeIdx, setTreeIdx] = useState(0);
  const selectedTree = data.alternativeTrees?.[treeIdx] ?? data.alternativeTrees?.[0];
  const treeSupport = data.phylogenyDiagnostics?.topologySupport.find(row => row.treeId === selectedTree?.treeId);
  const hasProjectedTopology = data.phylogenyDiagnostics && data.alternativeTrees?.length === 1
    && !data.phylogenyDiagnostics.enumerationTruncated
    && data.phylogenyDiagnostics.topologySupport[0]?.pointFeasible === true
    && !data.phylogenyDiagnostics.prevalences.some(row => row.missingMutations > 0);

  const ccfPlot = useMemo(
    () => [
      {
        type: 'bar',
        x: clones.map(c => c.cloneId),
        y: clones.map(c => c.cellularPrevalence),
        marker: { color: clones.map(c => (c.classification === 'TRUNK' ? '#176ab5' : '#298ff0')) },
      },
    ],
    [clones],
  );

  const treeElements = useMemo(() => buildClonalTreeElements(clones), [clones]);
  const unresolvedClones = clones.filter(c => !hasProjectedTopology && !c.parentCloneId && c.classification !== 'TRUNK');

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="CLONAL EVOLUTION"
        title="Tumour Clonal Architecture"
        subtitle="Inferred clone clusters · CCF and exclusive population fraction"
        envelope={envelope}
        exportName={`helix-evolution-${data.analysisId || 'result'}.json`}
        badgeText={`${clones.length} clones`}
      />

      {!data.phylogenyDiagnostics && <UncertaintyNotice uncertainty={data.reconstructionConfidence} label="Tree reconstruction confidence" />}
      {profile?.sampleMetadata?.some(sample=>sample.metadata?.syntheticFixture === true || sample.cancerType === 'SYNTHETIC') && <p>Synthetic fixture</p>}

      {!clones.length ? (
        <Empty icon={GitBranch} title="No clonal clusters identified">
          The clonal reconstruction module returned zero clusters.
        </Empty>
      ) : (
        <>
          <div className="pipeline-grid">
            <section className="panel compact-panel">
              <div className="eyebrow">CELLULAR PREVALENCE (CCF) BY CLONE</div>
              <LazyPlotlyChart
                data={ccfPlot}
                layout={{
                  yaxis: { title: 'Cellular prevalence (CCF)', range: [0, 1.05] },
                  xaxis: { title: 'Clone' },
                }}
                style={{ width: '100%', height: 300 }}
              />
            </section>

            <section className="panel compact-panel">
              <div className="eyebrow">INFERRED CLONAL TREE (UNRESOLVED CLONES REMAIN DISCONNECTED)</div>
              <LazyCytoscapeGraph
                elements={treeElements}
                layout={{ name: 'breadthfirst', directed: true, padding: 20 }}
                height={300}
              />
            </section>
          </div>

          {unresolvedClones.length > 0 && (
            <div className="info-notice module-notice-warn" role="status">
              <span>
                <strong>Unresolved ancestry:</strong> {unresolvedClones.map(c => c.cloneId).join(', ')} have no unique
                parent clone and are intentionally not forced into a connected tree.
              </span>
            </div>
          )}

          {data.alternativeTrees?.length > 0 && (
            <section className="panel compact-panel">
              <div className="panel-title">
                <div>
                  <h2>Feasible candidate trees ({data.alternativeTrees.length})</h2>
                  {treeSupport && <p>Conditional support {supportLabel(treeSupport.conditionalSupport)} · {
                    treeSupport.pointFeasible === null ? 'Some point CCFs unavailable'
                      : treeSupport.pointFeasible ? 'Feasible at point CCFs' : 'Requires CCFs within the interval bounds'
                  }</p>}
                </div>
                <select
                  aria-label="Alternative tree"
                  value={treeIdx}
                  onChange={e => setTreeIdx(Number(e.target.value))}
                >
                  {data.alternativeTrees.map((tree, i) => (
                    <option key={tree.treeId} value={i}>
                      {tree.treeId}
                    </option>
                  ))}
                </select>
              </div>
              {selectedTree.edges.length ? <ul>{selectedTree.edges.map(edge =>
                <li key={edge.childCloneId}>{edge.parentCloneId} → {edge.childCloneId}</li>
              )}</ul> : <p>All clones attach to the virtual root.</p>}
            </section>
          )}

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>Clone summary</h2>
              </div>
            </div>
            <div className="table-scroll">
              <table className="case-table" aria-label="Clone summary">
                <thead>
                  <tr>
                    <th>CLONE</th>
                    <th>CLASSIFICATION</th>
                    <th>CCF</th>
                    <th>EXCLUSIVE FRACTION</th>
                    <th>PARENT</th>
                    <th>MUTATIONS</th>
                    <th>ASSIGNMENT STABILITY</th>
                  </tr>
                </thead>
                <tbody>
                  {clones.map(c => (
                    <tr key={c.cloneId}>
                      <td>
                        <strong>{c.cloneId}</strong>
                      </td>
                      <td>
                        <Badge tone={c.classification === 'TRUNK' ? 'green' : 'neutral'}>
                          {c.classification || '—'}
                        </Badge>
                      </td>
                      <td>{typeof c.cellularPrevalence === 'number' ? c.cellularPrevalence.toFixed(3) : '—'}</td>
                      <td>
                        {typeof c.exclusivePopulationFraction === 'number'
                          ? c.exclusivePopulationFraction.toFixed(3)
                          : '— (null)'}
                      </td>
                      <td>{c.parentCloneId || (hasProjectedTopology ? 'Virtual root' : 'Unresolved')}</td>
                      <td>{c.mutationIds?.length ?? 0}</td>
                      <td>{supportLabel(c.confidence)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {data.phylogenyDiagnostics && <TreeEvidence diagnostics={data.phylogenyDiagnostics} />}
      {profile?.profileId && <CloneInputs profile={profile} inputs={envelope?.clonalInputs} clones={clones} />}
      {analysisId && data.assumptions?.some(note=>note.startsWith('Joint GMM')) && <JointDiagnostics key={analysisId}
        analysisId={analysisId} clones={clones} trees={data.alternativeTrees ?? []} hasStoredDiagnostics={Boolean(data.phylogenyDiagnostics)} />}
      <ProvenancePanel
        provenance={{ sources: envelope?.result?.provenance?.sources, notes: data.assumptions }}
        warnings={data.warnings}
      />
    </div>
  );
}

export default function AnalysisEvolutionPage() {
  const { analysisId } = useParams();
  const { analysis, profile } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('evolution', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slotCompleted = slots.some(s => s.moduleId === 'clonalEvolution' && s.status === 'COMPLETED');
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'clonalEvolution', {
    enabled: slotCompleted,
  });

  useEffect(() => {
    document.title = 'Tumour Evolution · Helix';
  }, []);

  const state = resolveModuleResultState({
    moduleId: 'clonalEvolution',
    analysis,
    capability,
    resultQuery,
  });

  return (
    <ResultStateGate state={state} title="Tumour Evolution">
      {state.data && <EvolutionResultView data={state.data} envelope={state.envelope} profile={profile} analysisId={analysisId} />}
    </ResultStateGate>
  );
}
