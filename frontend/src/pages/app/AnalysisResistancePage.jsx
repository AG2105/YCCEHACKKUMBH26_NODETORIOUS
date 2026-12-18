import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { Radar } from 'lucide-react';
import { Badge, Empty } from '../../components/ui';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import {
  ProvenancePanel,
  ResultHeader,
  ResultStateGate,
} from '../../components/science/ScientificPrimitives';
import { resolveModuleResultState } from '../../features/science/resultResolver';
import { resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';
import { useAnalysisModuleResultQuery, useCapabilitiesQuery } from '../../lib/query/hooks';

import { buildResistanceHeatmap } from '../../features/science/chartTransforms';

function AssayDetail({ assay, evidence, sample }) {
  if (!assay) return <p>Paired assay measurements unavailable.</p>;
  const {controlPopulations,treatedPopulations,durationDays,initialPopulation} = assay;
  const paired = Array.isArray(controlPopulations) && Array.isArray(treatedPopulations) && controlPopulations.length === treatedPopulations.length;
  return <>
    <h3>Supplied paired assay</h3>
    <p>{sample.sampleId} · Disease context {sample.cancerType ?? 'unavailable'} · Duration {durationDays ?? 'unavailable'} days</p>
    {initialPopulation != null && <p>Initial population {initialPopulation}</p>}
    {paired && <>
      <LazyPlotlyChart data={[
        {name:'Control',x:controlPopulations.map((_,index)=>index+1),y:controlPopulations,type:'bar'},
        {name:'Treated',x:treatedPopulations.map((_,index)=>index+1),y:treatedPopulations,type:'bar'},
      ]} layout={{height:260,barmode:'group',xaxis:{title:'Paired replicate',dtick:1},yaxis:{title:'Endpoint population'}}} />
      <div className="table-scroll"><table className="case-table" aria-label="Paired assay populations">
        <thead><tr><th>Replicate</th><th>Control population</th><th>Treated population</th></tr></thead>
        <tbody>{controlPopulations.map((value,index)=><tr key={index}><td>{index+1}</td><td>{value}</td><td>{treatedPopulations[index]}</td></tr>)}</tbody>
      </table></div>
    </>}
    <p>Measured time series unavailable. These observations are paired assay endpoints.</p>
    {evidence.length > 0 && <details><summary>Assay evidence provenance</summary>
      {evidence.map(entry=><dl className="meta-grid" key={entry.evidenceId}>
        <div><dt>Source</dt><dd>{entry.sourceDatabase} · {entry.sourceRecordId}</dd></div>
        <div><dt>Dataset version</dt><dd>{entry.datasetVersion ?? 'Unavailable'}</dd></div>
        <div><dt>Publication IDs</dt><dd>{entry.publicationIds.join(', ') || 'Unavailable'}</dd></div>
        <div><dt>Matched mutations</dt><dd>{entry.molecularProfile.mutationIds.join(', ')}</dd></div>
        <div><dt>Therapies</dt><dd>{entry.therapyIds.join(', ')}</dd></div>
        <div><dt>Source record</dt><dd>{entry.sourceUrl}</dd></div>
      </dl>)}
    </details>}
  </>;
}

export function ResistanceResultView({ data, envelope, profile, evidence = [] }) {
  const relationships = useMemo(() => data?.relationships || [], [data]);
  const [selectedRow, setSelectedRow] = useState(null);
  const matrix = useMemo(() => buildResistanceHeatmap(relationships), [relationships]);

  const hasNumeric = relationships.some(r => r.status === 'SUPPORTED' && typeof r.score === 'number');
  const sample = profile?.sampleMetadata?.length === 1 ? profile.sampleMetadata[0] : null;
  const assays = sample?.metadata?.quantitativeResponseAssays;
  const assay = selectedRow && Array.isArray(assays) ? assays.find(item=>item?.cloneId===selectedRow.cloneId && item.drugId===selectedRow.drugId) : null;

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="RESISTANCE FORECAST"
        title="Resistance Radar"
        subtitle={`Model ${data.modelVersion ?? 'unavailable'} · Observed treated/control population ratios`}
        envelope={envelope}
        exportName={`helix-resistance-${data.analysisId || 'result'}.json`}
        badgeText={`${relationships.length} pairs`}
      />
      {(sample?.metadata?.syntheticFixture === true || sample?.cancerType === 'SYNTHETIC') && <p>Synthetic fixture</p>}
      <p><Link to={`/app/analyses/${data.analysisId}/simulator`}>View simulated trajectories in Simulator</Link></p>

      {!relationships.length ? (
        <Empty icon={Radar} title="No clone-drug relationships">
          No drug IDs were evaluated for resistance forecasting.
        </Empty>
      ) : (
        <>
          <section className="panel compact-panel">
            <div className="eyebrow">CLONE × DRUG QUANTITATIVE RESPONSE HEATMAP (BLANK = UNKNOWN / UNTESTED)</div>
            {!hasNumeric && (
              <div className="info-notice module-notice-warn" role="status">
                <span>
                  No clone-drug pair has a supported numeric score. See each pair’s status and metric for its reason.
                </span>
              </div>
            )}
            <LazyPlotlyChart
              data={[
                {
                  type: 'heatmap',
                  x: matrix.drugs,
                  y: matrix.clones,
                  z: matrix.z,
                  text: matrix.text,
                  hovertemplate: 'Clone: %{y}<br>Drug: %{x}<br>Result: %{text}<extra></extra>',
                  colorscale: [
                    [0, '#176ab5'],
                    [0.5, '#e6f3ff'],
                    [1, '#b8755d'],
                  ],
                  showscale: hasNumeric,
                },
              ]}
              layout={{
                margin: { l: 120, r: 24, t: 20, b: 80 },
                xaxis: { title: 'Drug ID' },
                yaxis: { title: 'Clone ID' },
              }}
              style={{ width: '100%', height: Math.max(240, matrix.clones.length * 48 + 120) }}
            />
          </section>

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>Clone–drug matrix</h2>
                <p>Select any row to inspect metric definition, uncertainty, and supporting evidence IDs.</p>
              </div>
            </div>
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>CLONE</th>
                    <th>DRUG</th>
                    <th>STATUS</th>
                    <th>SCORE</th>
                    <th>METRIC</th>
                  </tr>
                </thead>
                <tbody>
                  {relationships.map((r, i) => (
                    <tr
                      key={`${r.cloneId}-${r.drugId}-${i}`}
                      className={`clickable-row ${selectedRow === r ? 'selected-row' : ''}`}
                      onClick={() => setSelectedRow(r)}
                    >
                      <td>
                        <strong>{r.cloneId}</strong>
                      </td>
                      <td>
                        <code>{r.drugId}</code>
                      </td>
                      <td>
                        <Badge tone={r.status === 'SUPPORTED' ? 'green' : 'amber'}>{r.status}</Badge>
                      </td>
                      <td>{typeof r.score === 'number' ? r.score.toFixed(4) : '— (null)'}</td>
                      <td>{r.metricDefinition || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {selectedRow && (
        <section className="panel compact-panel">
          <div className="eyebrow">
            PAIR DETAIL: {selectedRow.cloneId} × {selectedRow.drugId}
          </div>
          <dl className="meta-grid">
            <div>
              <dt>Status</dt>
              <dd>{selectedRow.status}</dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd>{typeof selectedRow.score === 'number' ? selectedRow.score : 'Unavailable'}</dd>
            </div>
            <div>
              <dt>Uncertainty</dt>
              <dd>{selectedRow.uncertainty ? <>
                {selectedRow.uncertainty.method} · {selectedRow.uncertainty.lower ?? '—'} to {selectedRow.uncertainty.upper ?? '—'}
                {selectedRow.uncertainty.confidenceLevel != null ? ` (${selectedRow.uncertainty.confidenceLevel * 100}% interval)` : ''}
                {selectedRow.uncertainty.notes?.map(note=><p key={note}>{note}</p>)}
              </> : 'Unavailable'}</dd>
            </div>
            <div>
              <dt>Supporting evidence IDs</dt>
              <dd>
                {selectedRow.supportingEvidenceIds?.length
                  ? selectedRow.supportingEvidenceIds.join(', ')
                  : 'None'}
              </dd>
            </div>
          </dl>
          <AssayDetail assay={assay} sample={sample} evidence={evidence.filter(entry=>selectedRow.supportingEvidenceIds?.includes(entry.evidenceId))} />
        </section>
      )}

      <ProvenancePanel
        provenance={{ sources: envelope?.result?.provenance?.sources, notes: data.assumptions }}
        warnings={data.warnings}
      />
    </div>
  );
}

export default function AnalysisResistancePage() {
  const { analysisId } = useParams();
  const { analysis, profile } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('resistance', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slotCompleted = slots.some(s => s.moduleId === 'resistanceForecast' && s.status === 'COMPLETED');
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'resistanceForecast', {
    enabled: capability.state === 'available' && slotCompleted,
  });
  const evidenceQuery = useAnalysisModuleResultQuery(analysisId, 'clinicalEvidence', {
    enabled: slotCompleted && slots.some(s=>s.moduleId === 'clinicalEvidence' && s.status === 'COMPLETED'),
  });

  useEffect(() => {
    document.title = 'Resistance Radar · Helix';
  }, []);

  const state = resolveModuleResultState({
    moduleId: 'resistanceForecast',
    analysis,
    capability,
    resultQuery,
  });

  return (
    <ResultStateGate state={state} title="Resistance Radar">
      {state.data && <ResistanceResultView data={state.data} envelope={state.envelope} profile={profile} evidence={evidenceQuery.data?.result?.data} />}
    </ResultStateGate>
  );
}
