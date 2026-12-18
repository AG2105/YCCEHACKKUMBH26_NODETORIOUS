import { useEffect, useMemo } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { Activity, ArrowRight, Sliders } from 'lucide-react';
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

export function PredictionResultView({ data, envelope, analysisId }) {
  const probs = useMemo(() => data?.classProbabilities || [], [data]);
  const contribs = useMemo(() => data?.featureContributions || [], [data]);
  const predictedClass = data?.predictedClass;
  const contextWarnings = (data?.warnings || []).filter(warning => ['OUT_OF_DOMAIN', 'UNVERIFIED_CONTEXT'].includes(warning.code));

  const sortedContribs = useMemo(
    () => [...contribs].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
    [contribs],
  );
  const topContribs = useMemo(() => sortedContribs.slice(0, 15).reverse(), [sortedContribs]);

  const probPlot = useMemo(
    () => [
      {
        type: 'bar',
        x: probs.map(p => p.classId),
        y: probs.map(p => p.probability),
        marker: { color: probs.map(p => (p.classId === predictedClass ? '#298ff0' : '#8d98a3')) },
      },
    ],
    [probs, predictedClass],
  );

  const contribPlot = useMemo(
    () => [
      {
        type: 'bar',
        orientation: 'h',
        x: topContribs.map(c => c.value),
        y: topContribs.map(c => c.featureId),
        marker: { color: topContribs.map(c => (c.value >= 0 ? '#298ff0' : '#b45309')) },
      },
    ],
    [topContribs],
  );

  const basalProb = probs.find(p => p.classId === 'Basal')?.probability ?? null;

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="PREDICTIVE ML"
        title="Cancer Subtype Prediction & Feature Attribution"
        subtitle={`Task: ${data.predictionTask || 'subtype_classification'} · Model: ${data.modelId || 'metabric-panel'} (${data.modelVersion || '0.1.0'})`}
        envelope={envelope}
        exportName={`helix-prediction-${data.analysisId || 'result'}.json`}
        badgeText={contextWarnings.length ? 'Unsupported model context' : data.predictedClass || 'Scored'}
      />

      {contextWarnings.length > 0 && <section className="info-notice module-notice-warn" role="status"><Activity size={18} /><div><strong>This profile is outside the model’s verified context.</strong><p>{contextWarnings.map(warning => warning.message).join(' ')} Displayed scores are model arithmetic and do not establish a supported subtype prediction for this profile.</p></div></section>}

      <UncertaintyNotice uncertainty={data.uncertainty} label="Research model uncertainty" />

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>PREDICTED CLASS</span>
            <Activity size={17} />
          </div>
          <strong>{data.predictedClass || '—'}</strong>
          <p>{data.featureSchemaVersion || 'metabric-panel-v1'}</p>
        </div>

        <div className="stat-card">
          <div>
            <span>BASAL PROBABILITY</span>
            <Activity size={17} />
          </div>
          <strong>{typeof basalProb === 'number' ? `${(basalProb * 100).toFixed(1)}%` : '—'}</strong>
          <p>Research probability (threshold 9.89%)</p>
        </div>

        <div className="stat-card">
          <div>
            <span>ACTIVE PANEL FEATURES</span>
            <Sliders size={17} />
          </div>
          <strong>{contribs.length}</strong>
          <p>
            <Link to={`/app/analyses/${analysisId}/counterfactuals`} className="source-link">
              Open counterfactual sandbox <ArrowRight size={12} />
            </Link>
          </p>
        </div>
      </div>

      {probs.length > 0 && (
        <section className="panel compact-panel">
          <div className="eyebrow">CLASS PROBABILITY DISTRIBUTION</div>
          <LazyPlotlyChart
            data={probPlot}
            layout={{
              margin: { l: 48, r: 24, t: 16, b: 40 },
              yaxis: { title: 'Probability', range: [0, 1] },
            }}
            style={{ width: '100%', height: 240 }}
          />
        </section>
      )}

      {!sortedContribs.length ? (
        <Empty icon={Activity} title="No active panel gene contributions">
          None of the mutations in this profile matched the 168-gene METABRIC logistic panel.
        </Empty>
      ) : (
        <>
          <section className="panel compact-panel">
            <div className="eyebrow">LOG-ODDS FEATURE CONTRIBUTIONS (ADDITIVE PANEL TERMS)</div>
            <LazyPlotlyChart
              data={contribPlot}
              layout={{
                margin: { l: 120, r: 24, t: 16, b: 44 },
                xaxis: { title: 'Log-odds contribution' },
              }}
              style={{ width: '100%', height: Math.max(240, topContribs.length * 26 + 60) }}
            />
          </section>

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>
                  Contributing genes <span className="count-pill">{sortedContribs.length}</span>
                </h2>
                <p>Additive log-odds contributions from the frozen METABRIC panel classifier.</p>
              </div>
            </div>
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>GENE</th>
                    <th>LOG-ODDS VALUE</th>
                    <th>DIRECTION</th>
                    <th>METHOD</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedContribs.map(c => (
                    <tr key={c.featureId}>
                      <td>
                        <strong>{c.featureId}</strong>
                      </td>
                      <td>{typeof c.value === 'number' ? c.value.toFixed(4) : '—'}</td>
                      <td>
                        <Badge tone={c.value >= 0 ? 'green' : 'amber'}>
                          {c.value >= 0 ? 'Toward Basal' : 'Against Basal'}
                        </Badge>
                      </td>
                      <td>{c.method}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {Array.isArray(data.warnings) && data.warnings.length > 0 && (
        <section className="panel compact-panel">
          <div className="eyebrow">MODEL SUPPORT WARNINGS</div>
          <ul className="plain-list">
            {data.warnings.map((w, idx) => (
              <li key={`${w.code}-${idx}`}>
                <strong>{w.code}:</strong> {w.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ProvenancePanel provenance={envelope?.provenance} />
    </div>
  );
}

export default function AnalysisPredictionsPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('predictions', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slot = slots.find(s => s.moduleId === 'prediction');
  const shouldFetch = capability.state === 'available' && slot?.status === 'COMPLETED';
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'prediction', { enabled: shouldFetch });
  const state = resolveModuleResultState({ moduleId: 'prediction', analysis, capability, resultQuery });

  useEffect(() => {
    document.title = 'Predictive ML · Helix';
  }, []);

  return (
    <ResultStateGate title="Predictive ML" state={state} analysisId={analysisId}>
      <PredictionResultView data={state.data} envelope={state.envelope} analysisId={analysisId} />
    </ResultStateGate>
  );
}
