import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, FileCheck2, ShieldCheck } from 'lucide-react';
import { Badge, Empty } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import {
  useCapabilitiesQuery,
  useProfileProvenanceQuery,
  useProfileQualityQuery,
  useProfileReadinessQuery,
  useProfileSegmentsQuery,
} from '../../lib/query/hooks';

export default function ProfileQualityPage({ embedded = false, profileOverride } = {}) {
  const { profileId: routeProfileId } = useParams();
  const context = useOutletContext() || {};
  const profile = profileOverride || context.profile;
  const profileId = profile?.profileId || routeProfileId;
  const [segPage, setSegPage] = useState(1);
  const [provPage, setProvPage] = useState(1);
  const [chrFilter, setChrFilter] = useState('');

  const capQuery = useCapabilitiesQuery();
  const qualityQuery = useProfileQualityQuery(profileId);
  const readinessQuery = useProfileReadinessQuery(profileId);
  const segmentsQuery = useProfileSegmentsQuery(profileId, { page: segPage, limit: 25 });
  const provenanceQuery = useProfileProvenanceQuery(profileId, { page: provPage, limit: 5 });

  useEffect(() => {
    if (!embedded) document.title = 'Data Quality & Readiness · Helix';
  }, [embedded]);

  const q = qualityQuery.data || {};
  const counts = q.counts || {};
  const diagnostics = Array.isArray(q.diagnostics) ? q.diagnostics : [];
  const warnings = Array.isArray(q.validationWarnings)
    ? q.validationWarnings
    : profile?.validationWarnings || [];
  const segments = segmentsQuery.data?.items || [];
  const filteredSegments = chrFilter ? segments.filter(s => s.chromosome === chrFilter) : segments;
  const segTotal = segmentsQuery.data?.pagination?.total ?? 0;
  const provItems = provenanceQuery.data?.items || [];
  const provTotal = provenanceQuery.data?.pagination?.total ?? 0;
  const sample = profile?.sampleMetadata?.[0] || {};
  const sourceFiles = profile?.sourceFiles || [];

  function resolveModuleRow(modId, readinessInfo) {
    const capMod = capQuery.data?.modules?.find(m => m.id === modId);
    let globalState = 'Unknown';
    if (capQuery.isError) globalState = 'Capability unknown';
    else if (capMod?.available) globalState = 'Globally available';
    else if (modId === 'signatures') globalState = 'Globally disabled';
    else if (capMod) globalState = 'Unregistered';

    let profileState = readinessInfo?.status || 'UNKNOWN';
    if (profileState === 'READY' && capMod?.available) profileState = 'Profile ready';
    else if (profileState === 'BLOCKED') {
      const missing = readinessInfo?.missingPrerequisites || [];
      profileState = missing.some(m => /build|sequencing|filter/i.test(m))
        ? 'Unsupported configuration'
        : 'Missing required input';
    }

    return { globalState, profileState, available: Boolean(capMod?.available) };
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">DATA QUALITY & PROVENANCE</div>
          {embedded ? <h2>Data Quality & Readiness</h2> : <h1>Data Quality & Readiness</h1>}
          <p>Actual ingestion metrics, profile readiness, copy-number segments, and source provenance.</p>
        </div>
        {!embedded && <Link to={`/app/profiles/${profileId}`} className="button button-outline button-small">
          Back to profile overview
        </Link>}
      </div>

      {qualityQuery.isLoading ? (
        <SkeletonBlock rows={3} />
      ) : qualityQuery.isError ? (
        <ApiErrorState error={qualityQuery.error} onRetry={() => qualityQuery.refetch()} />
      ) : (
        <div className="dashboard-stats">
          <div className="stat-card">
            <div>
              <span>INPUT / ACCEPTED ROWS</span>
              <FileCheck2 size={17} />
            </div>
            <strong>
              {counts.acceptedRows ?? q.dataQuality?.acceptedCount ?? profile?.mutationCount ?? '—'} /{' '}
              {counts.totalInputRows ?? q.dataQuality?.recordCount ?? '—'}
            </strong>
            <p>
              Rejected: {counts.rejectedRows ?? q.dataQuality?.rejectedCount ?? '—'} · Duplicates:{' '}
              {counts.duplicateRecords ?? '—'}
            </p>
          </div>

          <div className="stat-card">
            <div>
              <span>VAF & DEPTH AVAILABILITY</span>
              <FileCheck2 size={17} />
            </div>
            <strong>{typeof q.vafAvailableCount === 'number' ? q.vafAvailableCount : '—'}</strong>
            <p>
              Depth available:{' '}
              {typeof q.depthAvailableCount === 'number' ? q.depthAvailableCount : 'Not reported separately'}
            </p>
          </div>

          <div className="stat-card">
            <div>
              <span>COPY-NUMBER SEGMENTS</span>
              <FileCheck2 size={17} />
            </div>
            <strong>{counts.copyNumberSegments ?? segTotal}</strong>
            <p>Resolved build: {sample.genomeBuild || profile?.genomeBuild || 'Unspecified'}</p>
          </div>
        </div>
      )}

      {(warnings.length > 0 || diagnostics.length > 0) && (
        <section className="panel compact-panel">
          <div className="eyebrow">WARNINGS & NORMALIZATION DIAGNOSTICS</div>
          <div className="warning-stack">
            {warnings.map((w, i) => (
              <div key={i} className="info-notice module-notice-warn">
                <AlertTriangle size={15} />
                <span>
                  <strong>{w.code || 'WARNING'}:</strong> {w.message}
                </span>
              </div>
            ))}
          </div>
          {diagnostics.length > 0 && (
            <ul className="diagnostic-list">
              {diagnostics.slice(0, 20).map((d, i) => (
                <li key={i}>
                  {d.line ? `Line ${d.line}: ` : ''}
                  {d.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Module Readiness Matrix */}
      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Module readiness matrix <ShieldCheck size={17} />
            </h2>
            <p>Distinguishes global backend availability from profile-specific prerequisites.</p>
          </div>
        </div>
        {readinessQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : readinessQuery.isError ? (
          <ApiErrorState error={readinessQuery.error} onRetry={() => readinessQuery.refetch()} />
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>MODULE</th>
                  <th>GLOBAL BACKEND</th>
                  <th>PROFILE READINESS</th>
                  <th>MISSING PREREQUISITES</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(readinessQuery.data || {}).map(([modId, info]) => {
                  const row = resolveModuleRow(modId, info);
                  return (
                    <tr key={modId}>
                      <td>
                        <strong>{modId}</strong>
                      </td>
                      <td>
                        <Badge tone={row.available ? 'green' : 'amber'}>{row.globalState}</Badge>
                      </td>
                      <td>
                        <Badge tone={info.status === 'READY' ? 'green' : 'amber'}>{row.profileState}</Badge>
                      </td>
                      <td>{info.missingPrerequisites?.length ? info.missingPrerequisites.join(', ') : 'None'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Copy-Number Segments */}
      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Copy-number segments <span className="count-pill">{segTotal}</span>
            </h2>
            <p>Missing segments are not assumed diploid.</p>
          </div>
          {segments.length > 0 && (
            <label className="inline-select">
              Filter page chr
              <input
                aria-label="Filter segments by chromosome"
                value={chrFilter}
                onChange={e => setChrFilter(e.target.value.trim())}
                placeholder="e.g. 17"
                style={{ width: 80 }}
              />
            </label>
          )}
        </div>
        {segmentsQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : segmentsQuery.isError ? (
          <ApiErrorState error={segmentsQuery.error} onRetry={() => segmentsQuery.refetch()} />
        ) : !filteredSegments.length ? (
          <Empty title="No copy-number segments">
            {segTotal === 0
              ? 'No copy-number file was attached during ingestion.'
              : 'No segments on this page match the chromosome filter.'}
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>SAMPLE</th>
                  <th>CHR</th>
                  <th>START</th>
                  <th>END</th>
                  <th>TOTAL CN</th>
                  <th>MAJOR CN</th>
                  <th>MINOR CN</th>
                </tr>
              </thead>
              <tbody>
                {filteredSegments.map((s, idx) => (
                  <tr key={`${s.chromosome}-${s.startPosition}-${idx}`}>
                    <td>{s.sampleId || '—'}</td>
                    <td>{s.chromosome}</td>
                    <td>{s.startPosition.toLocaleString()}</td>
                    <td>{s.endPosition.toLocaleString()}</td>
                    <td>{s.totalCopyNumber ?? '—'}</td>
                    <td>{s.majorCopyNumber ?? '—'}</td>
                    <td>{s.minorCopyNumber ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {segTotal > 25 && (
          <div className="pagination">
            <span>
              Page {segPage} of {Math.ceil(segTotal / 25)}
            </span>
            <button type="button" disabled={segPage === 1} onClick={() => setSegPage(p => p - 1)}>
              Previous
            </button>
            <button type="button" disabled={segPage * 25 >= segTotal} onClick={() => setSegPage(p => p + 1)}>
              Next
            </button>
          </div>
        )}
      </section>

      {/* Provenance */}
      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Provenance & source files <span className="count-pill">{provTotal} chunks</span>
            </h2>
            <p>Distinguishes user-supplied metadata from detected file declarations and derived normalization IDs.</p>
          </div>
        </div>
        <div className="compact-panel">
          <dl className="meta-grid">
            <div>
              <dt>User-supplied purity / ploidy</dt>
              <dd>
                {typeof sample.tumourPurity === 'number' ? sample.tumourPurity : 'null'} /{' '}
                {typeof sample.ploidy === 'number' ? sample.ploidy : 'null'}
              </dd>
            </div>
            <div>
              <dt>Resolved genome build</dt>
              <dd>{sample.genomeBuild || profile?.genomeBuild || '—'}</dd>
            </div>
            <div>
              <dt>Source SHA-256 hashes</dt>
              <dd>
                {sourceFiles.length
                  ? sourceFiles.map(f => `${f.format}: ${String(f.sha256 || '').slice(0, 16)}…`).join(', ')
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Persisted timestamp</dt>
              <dd>{profile?.createdAt ? new Date(profile.createdAt).toLocaleString() : '—'}</dd>
            </div>
          </dl>
        </div>

        {provenanceQuery.isLoading ? (
          <SkeletonBlock rows={2} />
        ) : provenanceQuery.isError ? (
          <ApiErrorState error={provenanceQuery.error} onRetry={() => provenanceQuery.refetch()} />
        ) : provItems.length > 0 ? (
          <div className="compact-panel">
            <p className="notes-text">
              Showing provenance chunk {provPage} ({provItems.reduce((n, c) => n + c.records.length, 0)} records on this
              page).
            </p>
            {provTotal > 5 && (
              <div className="pagination">
                <span>
                  Page {provPage} of {Math.ceil(provTotal / 5)}
                </span>
                <button type="button" disabled={provPage === 1} onClick={() => setProvPage(p => p - 1)}>
                  Previous
                </button>
                <button type="button" disabled={provPage * 5 >= provTotal} onClick={() => setProvPage(p => p + 1)}>
                  Next
                </button>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <ScientificLimitationNote title="Quality transparency">
        Helix does not compute an aggregate quality score. Missing fields and rejected rows are reported directly from
        normalization diagnostics.
      </ScientificLimitationNote>
    </div>
  );
}
