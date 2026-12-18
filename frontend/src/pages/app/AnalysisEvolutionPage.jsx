import { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { GitBranch } from 'lucide-react';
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
import { useAnalysisModuleResultQuery, useCapabilitiesQuery } from '../../lib/query/hooks';

import { buildClonalTreeElements } from '../../features/science/chartTransforms';

export function EvolutionResultView({ data, envelope }) {
  const clones = useMemo(() => data?.clones || [], [data]);
  const [treeIdx, setTreeIdx] = useState(0);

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
  const unresolvedClones = clones.filter(c => !c.parentCloneId && c.classification !== 'TRUNK');

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="CLONAL EVOLUTION"
        title="Tumour Clonal Architecture"
        subtitle="Inferred single-bulk clusters. Overlapping cellular prevalence (CCF) is not exclusive population fraction."
        envelope={envelope}
        exportName={`helix-evolution-${data.analysisId || 'result'}.json`}
        badgeText={`${clones.length} clones`}
      />

      <UncertaintyNotice uncertainty={data.reconstructionConfidence} label="Tree reconstruction confidence" />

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
                  <h2>Alternative feasible trees ({data.alternativeTrees.length})</h2>
                  <p>Multiple infinite-sites trees are compatible with these CCF estimates.</p>
                </div>
                <select
                  aria-label="Alternative tree"
                  value={treeIdx}
                  onChange={e => setTreeIdx(Number(e.target.value))}
                >
                  {data.alternativeTrees.map((_, i) => (
                    <option key={i} value={i}>
                      Tree #{i + 1}
                    </option>
                  ))}
                </select>
              </div>
              <pre className="json-mini">{JSON.stringify(data.alternativeTrees[treeIdx], null, 2)}</pre>
            </section>
          )}

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>Clone summary</h2>
              </div>
            </div>
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>CLONE</th>
                    <th>CLASSIFICATION</th>
                    <th>CCF</th>
                    <th>EXCLUSIVE FRACTION</th>
                    <th>PARENT</th>
                    <th>MUTATIONS</th>
                    <th>CONFIDENCE</th>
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
                      <td>{c.parentCloneId || 'Unresolved (null)'}</td>
                      <td>{c.mutationIds?.length ?? 0}</td>
                      <td>{c.confidence ? JSON.stringify(c.confidence) : 'null'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <ProvenancePanel
        provenance={{ sources: envelope?.result?.provenance?.sources, notes: data.assumptions }}
        warnings={data.warnings}
      />
    </div>
  );
}

export default function AnalysisEvolutionPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('evolution', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slotCompleted = slots.some(s => s.moduleId === 'clonalEvolution' && s.status === 'COMPLETED');
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'clonalEvolution', {
    enabled: capability.state === 'available' && slotCompleted,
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
      {state.data && <EvolutionResultView data={state.data} envelope={state.envelope} />}
    </ResultStateGate>
  );
}
