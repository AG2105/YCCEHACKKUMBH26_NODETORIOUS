import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { Badge, Button, ErrorNotice } from './ui';
import LazyPlotlyChart from './charts/LazyPlotlyChart';

const SEED_PRESETS = [42, 731, 2026, 9901];
const fmt = value => (typeof value === 'number' ? value.toFixed(4) : '—');
const pct = value => (typeof value === 'number' ? `${value.toFixed(1)}%` : '—');

export default function SignatureRecoveryBenchmark({ defaultBuild = 'GRCh38' }) {
  const [seed, setSeed] = useState(42);
  const [selectedSampleId, setSelectedSampleId] = useState(null);

  const query = useQuery({
    queryKey: ['signature-benchmark', seed, defaultBuild],
    queryFn: ({ signal }) =>
      api('/signatures/benchmark', {
        method: 'POST',
        body: { seed, genomeBuild: defaultBuild === 'GRCh37' ? 'GRCh37' : 'GRCh38' },
        signal,
      }),
    staleTime: Infinity,
  });

  const data = query.data;
  const forward = data?.methods?.forward;
  const nnls = data?.methods?.nnls;
  const samples = useMemo(() => data?.samples || [], [data]);

  const activeSample = useMemo(() => {
    if (!samples.length) return null;
    if (selectedSampleId) {
      const found = samples.find(s => s.sampleId === selectedSampleId);
      if (found) return found;
    }
    return (
      samples.find(s => s.count === 1000 && s.complexity === 3 && s.forwardCosine >= 0.95) ||
      samples[Math.floor(samples.length / 2)]
    );
  }, [samples, selectedSampleId]);

  const strataPlot = useMemo(() => {
    if (!forward?.groups?.length || !nnls?.groups?.length) return [];
    const labels = forward.groups.map(g => `${g.count} mut · ${g.complexity} sig`);
    return [
      {
        type: 'bar',
        name: 'NNLS baseline',
        x: labels,
        y: nnls.groups.map(g => g.mean),
        marker: { color: '#a9c1da' },
      },
      {
        type: 'bar',
        name: 'Forward selection',
        x: labels,
        y: forward.groups.map(g => g.mean),
        marker: { color: '#298ff0' },
      },
    ];
  }, [forward, nnls]);

  const sampleWeightsPlot = useMemo(() => {
    if (!activeSample) return [];
    const keys = [
      ...new Set([
        ...Object.keys(activeSample.trueWeights || {}),
        ...Object.keys(activeSample.forwardWeights || {}),
        ...Object.keys(activeSample.nnlsWeights || {}),
      ]),
    ].sort();
    return [
      {
        type: 'bar',
        name: 'Ground truth',
        x: keys,
        y: keys.map(k => activeSample.trueWeights?.[k] ?? 0),
        marker: { color: '#183c61' },
      },
      {
        type: 'bar',
        name: 'Forward recovered',
        x: keys,
        y: keys.map(k => activeSample.forwardWeights?.[k] ?? 0),
        marker: { color: '#298ff0' },
      },
      {
        type: 'bar',
        name: 'NNLS recovered',
        x: keys,
        y: keys.map(k => activeSample.nnlsWeights?.[k] ?? 0),
        marker: { color: '#a9c1da' },
      },
    ];
  }, [activeSample]);

  return (
    <section className="panel compact-panel">
      <div className="panel-title">
        <div>
          <div className="eyebrow">COSINE RECOVERY GATE (TARGET ≥ 0.90)</div>
          <h2>Synthetic Mixed-Signature Recovery Benchmark</h2>
          <p>
            Evaluates {forward?.summary?.samples ?? 180} synthetic Dirichlet mixtures across COSMIC{' '}
            {data?.catalogueVersion || 'v3.6'} ({data?.genomeBuild || 'GRCh38'}) comparing Forward multinomial selection
            against NNLS baseline.
          </p>
        </div>
        <div className="capability-pills">
          {forward && (
            <Badge tone={forward.passed ? 'green' : 'amber'}>
              {forward.passed ? `TARGET ≥ 0.90 PASS (${fmt(forward.summary.mean)})` : `MEAN ${fmt(forward.summary.mean)}`}
            </Badge>
          )}
          <Button
            type="button"
            className="button-outline button-small"
            loading={query.isFetching}
            onClick={() => query.refetch()}
          >
            <RefreshCw size={14} /> Re-run
          </Button>
        </div>
      </div>

      <div className="capability-pills" style={{ marginBottom: '0.75rem' }}>
        {SEED_PRESETS.map(preset => (
          <Button
            key={preset}
            type="button"
            className={`button-small ${seed === preset ? '' : 'button-outline'}`}
            onClick={() => {
              setSelectedSampleId(null);
              setSeed(preset);
            }}
          >
            Seed {preset}
          </Button>
        ))}
      </div>

      <ErrorNotice error={query.error} />
      {query.isPending && <p role="status">Running synthetic COSMIC signature recovery benchmark…</p>}

      {forward && nnls && (
        <>
          <div className="dashboard-stats">
            <div className="stat-card">
              <div>
                <span>FORWARD MEAN COSINE</span>
                <Activity size={17} />
              </div>
              <strong>{fmt(forward.summary.mean)}</strong>
              <p>{forward.passed ? 'Meets ≥ 0.90 target' : 'Below 0.90 target'} · +{fmt(forward.summary.mean - nnls.summary.mean)} vs NNLS</p>
            </div>
            <div className="stat-card">
              <div>
                <span>MEDIAN EXPOSURE COSINE</span>
                <Activity size={17} />
              </div>
              <strong>{fmt(forward.summary.median)}</strong>
              <p>{pct(forward.summary.percentAtLeast090)} of tumours ≥ 0.90</p>
            </div>
            <div className="stat-card">
              <div>
                <span>NNLS BASELINE MEAN</span>
                <Activity size={17} />
              </div>
              <strong>{fmt(nnls.summary.mean)}</strong>
              <p>{pct(nnls.summary.percentAtLeast090)} of tumours ≥ 0.90</p>
            </div>
            <div className="stat-card">
              <div>
                <span>RECONSTRUCTION COSINE</span>
                <Activity size={17} />
              </div>
              <strong>{fmt(forward.summary.meanReconstructionCosine)}</strong>
              <p>{forward.summary.samples} mixtures · pool {(data.pool || []).length} sigs</p>
            </div>
          </div>

          <div className="wizard-subsection">
            <h3>Mean exposure cosine by mutation burden & signature count</h3>
            <LazyPlotlyChart
              data={strataPlot}
              layout={{
                barmode: 'group',
                height: 290,
                yaxis: { title: { text: 'Mean exposure cosine' }, range: [0, 1.05] },
                shapes: [
                  {
                    type: 'line',
                    xref: 'paper',
                    x0: 0,
                    x1: 1,
                    y0: 0.9,
                    y1: 0.9,
                    line: { color: '#16a34a', width: 2, dash: 'dash' },
                  },
                ],
                annotations: [
                  {
                    xref: 'paper',
                    x: 1,
                    y: 0.92,
                    xanchor: 'right',
                    text: '0.90 Target',
                    showarrow: false,
                    font: { color: '#16a34a', size: 11 },
                  },
                ],
              }}
            />
          </div>

          {activeSample && (
            <div className="wizard-subsection">
              <div className="panel-title">
                <div>
                  <h3>True vs recovered COSMIC weights (sample inspection)</h3>
                  <p>
                    Forward cosine <strong>{fmt(activeSample.forwardCosine)}</strong> · NNLS cosine{' '}
                    <strong>{fmt(activeSample.nnlsCosine)}</strong> · Spectrum reconstruction{' '}
                    <strong>{fmt(activeSample.reconstructionCosine)}</strong>
                  </p>
                </div>
                <label>
                  Synthetic tumour{' '}
                  <select
                    aria-label="Synthetic tumour sample"
                    value={activeSample.sampleId}
                    onChange={e => setSelectedSampleId(Number(e.target.value))}
                  >
                    {samples.map(s => (
                      <option key={s.sampleId} value={s.sampleId}>
                        #{s.sampleId} · {s.count} mut · {s.complexity} sigs (cos {s.forwardCosine.toFixed(3)})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <LazyPlotlyChart
                data={sampleWeightsPlot}
                layout={{
                  barmode: 'group',
                  height: 270,
                  yaxis: { title: { text: 'Signature weight share' }, range: [0, 1.05] },
                }}
              />
            </div>
          )}

          <details>
            <summary>Stratum breakdown ({forward.groups.length} strata, 20 replicates each)</summary>
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>Mutations</th>
                    <th>Signatures</th>
                    <th>NNLS mean</th>
                    <th>Forward mean</th>
                    <th>Forward median</th>
                    <th>Forward ≥ 0.90</th>
                    <th>Recon cosine</th>
                  </tr>
                </thead>
                <tbody>
                  {forward.groups.map((g, i) => (
                    <tr key={`${g.count}-${g.complexity}`}>
                      <td>{g.count.toLocaleString()}</td>
                      <td>{g.complexity}</td>
                      <td>{fmt(nnls.groups[i]?.mean)}</td>
                      <td><strong>{fmt(g.mean)}</strong></td>
                      <td>{fmt(g.median)}</td>
                      <td>{pct(g.percentAtLeast090)}</td>
                      <td>{fmt(g.meanReconstructionCosine)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
