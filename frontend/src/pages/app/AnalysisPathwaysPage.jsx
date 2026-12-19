import JourneyRequirements from '../../features/analysis/JourneyRequirements';
import TumorResearchPanel from './TumorResearchPanel';
import { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Network, Search } from 'lucide-react';
import { Badge, Empty } from '../../components/ui';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import {
  ProvenancePanel,
  ResultHeader,
  ResultStateGate,
  UncertaintyNotice,
} from '../../components/science/ScientificPrimitives';
import { resolveModuleResultState } from '../../features/science/resultResolver';
import { resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';
import { useAnalysisModuleResultQuery, useCapabilitiesQuery } from '../../lib/query/hooks';

export function PathwayResultView({ data, envelope }) {
  const [query, setQuery] = useState('');
  const [selectedPathway, setSelectedPathway] = useState(null);

  const pathways = useMemo(() => data?.pathways || [], [data]);
  const contributions = useMemo(() => data?.mutationContributions || [], [data]);
  const filtered = useMemo(
    () =>
      pathways.filter(p =>
        `${p.pathwayId} ${p.name} ${(p.affectedGenes || []).join(' ')}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [pathways, query],
  );

  const top15 = useMemo(() => [...filtered].slice(0, 15).reverse(), [filtered]);
  const barData = useMemo(
    () => [
      {
        type: 'bar',
        orientation: 'h',
        x: top15.map(p => p.disruptionScore ?? p.score ?? 0),
        y: top15.map(p => p.name || p.pathwayId),
        marker: { color: '#298ff0' },
      },
    ],
    [top15],
  );

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="PATHWAY INTELLIGENCE"
        title="Pathway Propagation Scores"
        subtitle={`Graph version: ${data.graphVersion || '—'} · Metric: ${data.metricDefinition || 'Personalized PageRank mass (uncalibrated)'}`}
        envelope={envelope}
        exportName={`helix-pathways-${data.analysisId || 'result'}.json`}
        badgeText={`${pathways.length} pathways`}
      />

      <UncertaintyNotice uncertainty={data.uncertainty} label="Pathway score uncertainty" />

      {!pathways.length ? (
        <Empty icon={Network} title="No pathways returned">
          No Reactome pathways met the network propagation criteria for this profile.
        </Empty>
      ) : (
        <>
          <section className="panel compact-panel">
            <div className="eyebrow">TOP RANKED PATHWAYS (UNCALIBRATED PAGERANK MASS — NOT CLINICAL RISK)</div>
            <LazyPlotlyChart
              data={barData}
              layout={{
                margin: { l: 220, r: 24, t: 20, b: 44 },
                xaxis: { title: 'Propagation score' },
              }}
              style={{ width: '100%', height: Math.max(260, top15.length * 28 + 60) }}
            />
          </section>

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>
                  Affected pathways <span className="count-pill">{filtered.length}</span>
                </h2>
                <p>Click a pathway row to inspect affected genes and mutation contributions.</p>
              </div>
              <div className="search-input" style={{ maxWidth: 280 }}>
                <Search size={15} />
                <input
                  aria-label="Search pathways"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search pathway or gene…"
                />
              </div>
            </div>

            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>PATHWAY</th>
                    <th>SCORE</th>
                    <th>AFFECTED GENES</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(p => (
                    <tr
                      key={p.pathwayId}
                      className={`clickable-row ${selectedPathway?.pathwayId === p.pathwayId ? 'selected-row' : ''}`}
                      onClick={() => setSelectedPathway(p)}
                    >
                      <td>
                        <strong>{p.name || p.pathwayId}</strong>
                        <small className="mut-id-sub">{p.pathwayId}</small>
                      </td>
                      <td>{typeof p.disruptionScore === 'number' ? p.disruptionScore.toFixed(5) : p.score ?? '—'}</td>
                      <td>
                        <div className="capability-pills">
                          {(p.affectedGenes || []).slice(0, 8).map(g => (
                            <Badge key={g}>{g}</Badge>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {selectedPathway && (
        <section className="panel compact-panel">
          <div className="eyebrow">PATHWAY DETAIL: {selectedPathway.pathwayId}</div>
          <h3>{selectedPathway.name}</h3>
          <p className="notes-text">
            Affected genes: {(selectedPathway.affectedGenes || []).join(', ') || 'None'}
          </p>
        </section>
      )}

      {contributions.length > 0 && (
        <section className="panel cases-panel">
          <div className="panel-title">
            <div>
              <h2>Mutation contributions ({contributions.length})</h2>
              <p>Per-mutation propagation mass from unit-seed personalized PageRank.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>MUTATION ID</th>
                  <th>GENE</th>
                  <th>CONTRIBUTION</th>
                </tr>
              </thead>
              <tbody>
                {contributions.slice(0, 50).map((c, idx) => (
                  <tr key={`${c.mutationId}-${idx}`}>
                    <td>
                      <code>{c.mutationId}</code>
                    </td>
                    <td>{c.gene || '—'}</td>
                    <td>{typeof c.contribution === 'number' ? c.contribution.toFixed(5) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ProvenancePanel
        provenance={{ sources: data.sourceReferences, notes: envelope?.result?.provenance?.notes }}
        warnings={data.warnings}
      />
    </div>
  );
}

function CanonicalPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('pathways', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slotCompleted = slots.some(s => s.moduleId === 'pathways' && s.status === 'COMPLETED');
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'pathways', {
    enabled: capability.state === 'available' && slotCompleted,
  });

  useEffect(() => {
    document.title = 'Pathway Intelligence · Helix';
  }, []);

  const state = resolveModuleResultState({
    moduleId: 'pathways',
    analysis,
    capability,
    resultQuery,
  });

  return (
    <ResultStateGate state={state} title="Pathway Intelligence">
      {state.data && <PathwayResultView data={state.data} envelope={state.envelope} />}
    </ResultStateGate>
  );
}

export default function AnalysisPathwaysPage() {
  const { analysis } = useOutletContext() || {};
  const hasResearch = (analysis?.slots || analysis?.modules || []).some(slot => slot.moduleId === 'tumorResearch');
  return <><JourneyRequirements modules={['tumorResearch','pathways']} title="Pathway requirements" />{hasResearch ? <TumorResearchPanel analysis={analysis} section="pathways" /> : <CanonicalPage />}</>;
}
