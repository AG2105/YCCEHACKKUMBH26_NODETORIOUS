import JourneyRequirements from '../../features/analysis/JourneyRequirements';
import TumorResearchPanel from './TumorResearchPanel';
import SignatureRecoveryBenchmark from '../../components/SignatureRecoveryBenchmark';
import { useEffect, useMemo } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Activity } from 'lucide-react';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import {
  ProvenancePanel,
  ResultHeader,
  ResultStateGate,
  UncertaintyNotice,
} from '../../components/science/ScientificPrimitives';
import { spectrumRows } from '../../features/science/chartTransforms';
import { resolveModuleResultState } from '../../features/science/resultResolver';
import { resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';
import { useAnalysisModuleResultQuery, useCapabilitiesQuery } from '../../lib/query/hooks';

const SBS_COLORS = {
  'C>A': '#03bcee',
  'C>G': '#010101',
  'C>T': '#e32925',
  'T>A': '#cbc9c9',
  'T>C': '#6499cf',
  'T>G': '#edc5c4',
};

function getSubClass(channel) {
  const m = String(channel).match(/\[([ACGT]>[ACGT])\]/);
  return m ? m[1] : 'Other';
}

export function SignatureResultView({ data, envelope }) {
  const sbs = useMemo(() => spectrumRows(data?.sbs96Spectrum), [data]);
  const recon = useMemo(() => spectrumRows(data?.reconstructedSpectrum), [data]);
  const weights = useMemo(() => data?.signatureWeights || [], [data]);

  const spectrumPlot = useMemo(() => {
    const x = sbs.map(c => c.channel);
    const yObs = sbs.map(c => c.count ?? c.proportion ?? 0);
    const colors = x.map(ch => SBS_COLORS[getSubClass(ch)] || '#298ff0');
    const traces = [
      {
        type: 'bar',
        name: 'Observed SBS96',
        x,
        y: yObs,
        marker: { color: colors },
      },
    ];
    if (recon.length === sbs.length && recon.length > 0) {
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: 'Reconstructed',
        x,
        y: sbs.map(channel => { const row = recon.find(item => item.channel === channel.channel); return row?.count ?? row?.proportion ?? null; }),
        line: { color: '#183c61', width: 1.8 },
      });
    }
    return traces;
  }, [sbs, recon]);

  const exposurePlot = useMemo(() => {
    return [
      {
        type: 'bar',
        x: weights.map(w => w.signatureId),
        y: weights.map(w => w.weight ?? w.exposure ?? 0),
        marker: { color: '#298ff0' },
      },
    ];
  }, [weights]);

  return (
    <div className="page-stack">
      <ResultHeader
        eyebrow="MUTATIONAL SIGNATURES"
        title="SBS96 Mutational Signatures"
        subtitle={`Catalogue: ${data.referenceSignatureVersion || 'COSMIC'} · Model: ${data.modelVersion || 'NNLS'}`}
        envelope={envelope}
        exportName={`helix-signatures-${data.analysisId || 'result'}.json`}
        badgeText={data.genomeBuild || 'Unknown'}
      />

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>DETECTED SIGNATURES</span>
            <Activity size={17} />
          </div>
          <strong>{data.detectedSignatureIds?.length ?? weights.length}</strong>
          <p>{data.detectedSignatureIds?.join(', ') || 'None above threshold'}</p>
        </div>
        <div className="stat-card">
          <div>
            <span>RECONSTRUCTION ERROR</span>
            <Activity size={17} />
          </div>
          <strong>
            {typeof (data.reconstructionError?.value ?? data.reconstructionError) === 'number' ? (data.reconstructionError?.value ?? data.reconstructionError).toFixed(4) : '—'}
          </strong>
          <p>{data.reconstructionError?.metric || 'Reconstruction residual'}</p>
        </div>
        <div className="stat-card">
          <div>
            <span>MUTATION COUNT</span>
            <Activity size={17} />
          </div>
          <strong>{sbs.length ? sbs.reduce((acc, c) => acc + (c.count || 0), 0) : '—'}</strong>
          <p>SBS96 trinucleotide context</p>
        </div>
      </div>

      <UncertaintyNotice uncertainty={data.uncertainty} label="Exposure uncertainty" />

      {sbs.length > 0 && (
        <section className="panel compact-panel">
          <div className="eyebrow">OBSERVED VS RECONSTRUCTED SBS96 SPECTRUM</div>
          <LazyPlotlyChart
            data={spectrumPlot}
            layout={{
              xaxis: { title: 'Trinucleotide channel', tickangle: -60, tickfont: { size: 8 } },
              yaxis: { title: 'Count / Proportion' },
            }}
          />
        </section>
      )}

      {weights.length > 0 && (
        <section className="panel compact-panel">
          <div className="eyebrow">SIGNATURE EXPOSURES</div>
          <LazyPlotlyChart
            data={exposurePlot}
            layout={{
              xaxis: { title: 'COSMIC Signature' },
              yaxis: { title: weights.every(weight => weight.unit === 'mutation_count') ? 'Mutation count' : 'Relative weight' },
            }}
            style={{ width: '100%', height: 280 }}
          />
        </section>
      )}

      <ProvenancePanel provenance={envelope?.result?.provenance} warnings={data.warnings} />
    </div>
  );
}

function CanonicalPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const capability = resolveModuleCapability('signatures', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  const slots = analysis?.slots || analysis?.modules || [];
  const slotCompleted = slots.some(s => s.moduleId === 'signatures' && s.status === 'COMPLETED');
  const resultQuery = useAnalysisModuleResultQuery(analysisId, 'signatures', {
    enabled: slotCompleted,
  });

  useEffect(() => {
    document.title = 'Mutational Signatures · Helix';
  }, []);

  const state = resolveModuleResultState({
    moduleId: 'signatures',
    analysis,
    capability,
    resultQuery,
  });

  return (
    <ResultStateGate state={state} title="Mutational Signatures">
      {state.data && <SignatureResultView data={state.data} envelope={state.envelope} />}
      <SignatureRecoveryBenchmark />
    </ResultStateGate>
  );
}

export default function AnalysisSignaturesPage() {
  const { analysis } = useOutletContext() || {};
  const hasResearch = (analysis?.slots || analysis?.modules || []).some(slot => slot.moduleId === 'tumorResearch');
  return <><JourneyRequirements modules={['tumorResearch','signatures']} title="Signature requirements" />{hasResearch ? <TumorResearchPanel analysis={analysis} section="signatures" /> : <CanonicalPage />}</>;
}
