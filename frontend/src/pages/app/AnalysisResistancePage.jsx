import { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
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

export function ResistanceResultView({ data, envelope }) {
  const relationships = useMemo(() => data?.relationships || [], [data]);
  const [selectedRow, setSelectedRow] = useState(null);
  const matrix = useMemo(() => buildResistanceHeatmap(relationships), [relationships]);

  const hasNumeric = relationships.some(r => r.status === 'SUPPORTED' && typeof r.score === 'number');

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="RESISTANCE FORECAST"
        title="Resistance Radar"
        subtitle={`Model: ${data.modelVersion || 'paired-assay-ratio-v1'} · UNKNOWN rows are never rendered as zero.`}
        envelope={envelope}
        exportName={`helix-resistance-${data.analysisId || 'result'}.json`}
        badgeText={`${relationships.length} pairs`}
      />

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
                  All {relationships.length} clone-drug pairs have status <strong>UNKNOWN</strong> (null score) because
                  no matched quantitative assay dataset was supplied. Narrative CIViC evidence is not converted to
                  scores.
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
                    [0, '#298ff0'],
                    [0.5, '#d7e2ee'],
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
              <dd>{typeof selectedRow.score === 'number' ? selectedRow.score : 'null (UNKNOWN)'}</dd>
            </div>
            <div>
              <dt>Uncertainty</dt>
              <dd>{selectedRow.uncertainty ? JSON.stringify(selectedRow.uncertainty) : 'null'}</dd>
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
  const { analysis } = useOutletContext() || {};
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
      {state.data && <ResistanceResultView data={state.data} envelope={state.envelope} />}
    </ResultStateGate>
  );
}
