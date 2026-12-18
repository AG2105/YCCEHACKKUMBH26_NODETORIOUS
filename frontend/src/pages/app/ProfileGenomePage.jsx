import { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { Activity, Search } from 'lucide-react';
import { Badge, Button, Empty } from '../../components/ui';
import {
  ApiErrorState,
  CapabilityUnavailableState,
  PageLoading,
  ScientificLimitationNote,
} from '../../components/common/StateViews';
import LazyIgvBrowser from '../../components/charts/LazyIgvBrowser';
import { useProfileGenomeBrowserQuery } from '../../lib/query/hooks';

export default function ProfileGenomePage() {
  const { profileId: routeProfileId } = useParams();
  const context = useOutletContext() || {};
  const profileId = routeProfileId || context.profile?.profileId || context.analysis?.profileId;
  const [searchParams, setSearchParams] = useSearchParams();
  const initialLocus = searchParams.get('locus') || '';

  const gbQuery = useProfileGenomeBrowserQuery(profileId);
  const [selectedSampleIdx, setSelectedSampleIdx] = useState(0);
  const [locusDraft, setLocusDraft] = useState({ url: initialLocus, value: initialLocus });
  const locusInput = locusDraft.url === initialLocus ? locusDraft.value : initialLocus;
  const setLocusInput = value => setLocusDraft({ url: initialLocus, value });
  const activeLocus = initialLocus;
  const [hiddenTracks, setHiddenTracks] = useState(new Set());
  const [selectedFeature, setSelectedFeature] = useState(null);

  useEffect(() => {
    document.title = 'Genome Browser · Helix';
  }, []);

  const samples = gbQuery.data?.tracks || [];
  const currentSample = samples[selectedSampleIdx] || samples[0] || null;
  const warnings = gbQuery.data?.warnings || [];

  const visibleTracks = useMemo(() => {
    if (!currentSample) return [];
    return currentSample.tracks.filter(t => !hiddenTracks.has(t.name));
  }, [currentSample, hiddenTracks]);

  const allFeatures = useMemo(
    () => visibleTracks.flatMap(t => t.features || []),
    [visibleTracks],
  );

  function handleSearchLocus(e) {
    e.preventDefault();
    const trimmed = locusInput.trim();
    const next = new URLSearchParams(searchParams);
    if (trimmed) next.set('locus', trimmed);
    else next.delete('locus');
    setSearchParams(next, { replace: true });
  }

  function toggleTrack(name) {
    setHiddenTracks(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  if (gbQuery.isLoading) return <PageLoading message="Loading genomic tracks…" />;

  if (gbQuery.isError) {
    if (gbQuery.error?.status === 413) {
      return (
        <CapabilityUnavailableState
          title="Profile exceeds Genome Browser record limit"
          state="unavailable"
          reason="The backend limits genome-browser reconstruction to 10,000 records per profile. Use Mutation Explorer for server-paginated exploration."
        />
      );
    }
    return <ApiErrorState error={gbQuery.error} onRetry={() => gbQuery.refetch()} />;
  }

  if (!currentSample || !currentSample.genomeAssembly) {
    return (
      <Empty icon={Activity} title="Genome assembly unavailable">
        The profile does not declare a supported genome assembly (hg38 / hg19) or has no genomic tracks.
      </Empty>
    );
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">GENOMIC TRACK EXPLORER</div>
          <h1>Genome Browser</h1>
          <p>
            Sample <code>{currentSample.sampleId}</code> · Assembly{' '}
            <Badge tone="green">{currentSample.genomeAssembly}</Badge>{' '}
            {currentSample.genomeBuild && <Badge>{currentSample.genomeBuild}</Badge>}
          </p>
        </div>
        <Button className="button-outline button-small" onClick={() => context.openVisualiserPanel?.('mutations')}>Mutation Explorer</Button>
      </div>

      <section className="panel compact-panel">
        <div className="case-filters" style={{ padding: 0 }}>
          <form className="cancer-filter-form" onSubmit={handleSearchLocus}>
            <div className="search-input">
              <Search size={15} />
              <input
                aria-label="Genomic locus or gene"
                value={locusInput}
                onChange={e => setLocusInput(e.target.value)}
                placeholder={`Locus (e.g. ${currentSample.defaultLocus})`}
              />
            </div>
            <Button type="submit" className="button-small">
              Navigate
            </Button>
          </form>

          {samples.length > 1 && (
            <label className="inline-select">
              Sample
              <select
                aria-label="Select sample tracks"
                value={selectedSampleIdx}
                onChange={e => setSelectedSampleIdx(Number(e.target.value))}
              >
                {samples.map((s, idx) => (
                  <option key={s.sampleId} value={idx}>
                    {s.sampleId}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="capability-pills">
          {currentSample.tracks.map(t => (
            <label key={t.name} className="checkbox-label">
              <input
                type="checkbox"
                checked={!hiddenTracks.has(t.name)}
                onChange={() => toggleTrack(t.name)}
              />
              <Badge tone="neutral">
                {t.name} ({t.features.length})
              </Badge>
            </label>
          ))}
        </div>
      </section>

      <section className="panel compact-panel">
        <LazyIgvBrowser
          genomeAssembly={currentSample.genomeAssembly}
          locus={activeLocus || currentSample.defaultLocus}
          tracks={visibleTracks}
          onSelectFeature={setSelectedFeature}
        />
      </section>

      {selectedFeature && (
        <section className="panel compact-panel" aria-label="Selected genomic feature">
          <div className="eyebrow">SELECTED TRACK FEATURE</div>
          <dl className="meta-grid">
            {Object.entries(selectedFeature).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v === null || v === undefined ? '—' : String(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Track variants <span className="count-pill">{allFeatures.length}</span>
            </h2>
            <p>Click any variant to center the IGV browser on its locus.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="case-table">
            <thead>
              <tr>
                <th>FEATURE</th>
                <th>GENE</th>
                <th>LOCUS</th>
                <th>VAF</th>
                <th>SEVERITY SCORE</th>
              </tr>
            </thead>
            <tbody>
              {allFeatures.slice(0, 50).map((f, idx) => {
                const locus = `${f.chr}:${Math.max(1, f.start - 50)}-${f.end + 50}`;
                return (
                  <tr
                    key={`${f.mutationId || f.name}-${idx}`}
                    className="clickable-row"
                    onClick={() => {
                      setLocusInput(locus);
                      const next = new URLSearchParams(searchParams);
                      next.set('locus', locus);
                      setSearchParams(next, { replace: true });
                    }}
                  >
                    <td>
                      <strong>{f.name}</strong>
                    </td>
                    <td>{f.gene || '—'}</td>
                    <td>
                      <code>{f.chr}:{f.start}–{f.end}</code>
                    </td>
                    <td>{typeof f.vaf === 'number' ? f.vaf.toFixed(4) : '—'}</td>
                    <td>{typeof f.severityScore === 'number' ? f.severityScore : '— (null)'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ScientificLimitationNote title="Genomic track limitations">
        {warnings.join(' ') || 'Coordinates derive from the stored profile; no sequencing coverage or severity scores are fabricated.'}
      </ScientificLimitationNote>
    </div>
  );
}
