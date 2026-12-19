import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Dna,
  FileCheck2,
  FolderOpen,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import {
  useLaunchMed03AnalysisMutation,
  useProfileAnalysesQuery,
  useProfileProvenanceQuery,
  useProfileQualityQuery,
  useProfileReadinessQuery,
} from '../../lib/query/hooks';

export default function ProfileOverviewPage() {
  const { profileId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [includeResearch, setIncludeResearch] = useState(true);
  const { profile, researchCase } = useOutletContext() || {};

  const historyQuery = useProfileAnalysesQuery(profileId, { page: 1, limit: 1 });
  const qualityQuery = useProfileQualityQuery(profileId);
  const readinessQuery = useProfileReadinessQuery(profileId);
  const provenanceQuery = useProfileProvenanceQuery(profileId, { page: 1, limit: 1 });
  const launchMutation = useLaunchMed03AnalysisMutation(profileId);

  useEffect(() => {
    document.title = 'Profile Overview · Helix';
  }, []);

  if (!profile) return null;

  const latestRun = historyQuery.data?.items?.[0];
  const sample = profile.sampleMetadata?.[0] || {};
  const sourceFiles = profile.sourceFiles || [];
  const warnings = profile.validationWarnings || [];
  const duplicateNotice = location.state?.duplicate;

  async function handleRunClinical() {
    try {
      const run = await launchMutation.mutateAsync();
      navigate(`/app/analyses/${run.analysisId}`, { state: { autoResearch: includeResearch } });
    } catch {
      // Surfaced via launchMutation.error
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">PERSISTED MUTATION PROFILE</div>
          <h1>Profile overview</h1>
          <p>
            Sample <code>{sample.sampleId || 'Unspecified'}</code> · {profile.mutationCount} normalized mutations
          </p>
        </div>
        <Button className="button-outline" loading={launchMutation.isPending} onClick={handleRunClinical}>
          <Play size={16} /> Analyze
        </Button>
      </div>

      {duplicateNotice && (
        <div className="info-notice" role="status">
          <span>An identical matching profile already existed for this file and metadata; showing the persisted profile.</span>
        </div>
      )}

      <ErrorNotice error={launchMutation.error} />
      {latestRun && <div className="case-next-step"><strong>Continue your saved analysis · {latestRun.status}</strong><span>You can review existing results without uploading or running the same profile again.</span><Link className="source-link" to={`/app/analyses/${latestRun.analysisId}`}>Open saved results</Link><Link className="source-link" to={`/app/analyses/${latestRun.analysisId}/report`}>Open saved report</Link></div>}
      <section className="panel compact-panel profile-journey-actions"><h2>Next: Analyze this profile</h2><p>Use the Analyze button above. Your file and cancer context are already selected; the server runs eligible research stages and explains any missing inputs. Ensembl and CIViC may be used for online annotation and evidence.</p><label className="checkbox-label"><input type="checkbox" checked={includeResearch} onChange={event => setIncludeResearch(event.target.checked)} /><span>Also retrieve PubMed research automatically when you open Evidence after analysis</span></label><p className="table-note">PubMed receives gene, available protein-change, and cancer search terms. Purity and copy-number inputs are needed only for specialist analyses.</p></section>

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>NORMALIZED MUTATIONS</span>
            <Dna size={17} />
          </div>
          <strong>{profile.mutationCount}</strong>
          <p>Build: {sample.genomeBuild || profile.genomeBuild || 'Unspecified'}</p>
        </div>

        <div className="stat-card">
          <div>
            <span>TUMOUR PURITY</span>
            <SlidersHorizontal size={17} />
          </div>
          <strong>
            {typeof sample.tumourPurity === 'number' ? `${Math.round(sample.tumourPurity * 1000) / 10}%` : '—'}
          </strong>
          <p>
            {typeof sample.tumourPurity === 'number'
              ? `Fraction ${sample.tumourPurity} (user-supplied)`
              : 'Not provided (null)'}
          </p>
        </div>

        <div className="stat-card">
          <div>
            <span>COPY-NUMBER DATA</span>
            <FileCheck2 size={17} />
          </div>
          <strong>
            {qualityQuery.isLoading
              ? '…'
              : typeof qualityQuery.data?.counts?.copyNumberSegments === 'number'
                ? qualityQuery.data.counts.copyNumberSegments
                : typeof profile.segmentCount === 'number'
                  ? profile.segmentCount
                  : '—'}
          </strong>
          <p>{sourceFiles.length > 1 ? 'Copy-number file attached' : 'No copy-number segments attached'}</p>
        </div>
      </div>

      <details className="panel compact-panel record-details"><summary>Sample details</summary>
        <div className="panel-title">
          <div>
            <h2>Sample & provenance metadata</h2>
            <p>Persisted values from normalization. Missing biological fields remain null.</p>
          </div>
          {profile.caseId && (
            <Link to={`/app/cases/${profile.caseId}`} className="source-link">
              <FolderOpen size={14} /> {researchCase?.displayLabel || 'Parent case'}
            </Link>
          )}
        </div>
        <dl className="meta-grid">
          <div>
            <dt>Profile ID</dt>
            <dd>
              <code>{profile.profileId}</code>
            </dd>
          </div>
          <div>
            <dt>Sample ID</dt>
            <dd>{sample.sampleId || 'Not specified'}</dd>
          </div>
          <div>
            <dt>Sequencing type</dt>
            <dd>{sample.sequencingType || 'Not specified (null)'}</dd>
          </div>
          <div>
            <dt>Sample type</dt>
            <dd>{sample.sampleType || 'Not specified (null)'}</dd>
          </div>
          <div>
            <dt>Ploidy</dt>
            <dd>{typeof sample.ploidy === 'number' ? sample.ploidy : 'Not specified (null)'}</dd>
          </div>
          <div>
            <dt>Provenance chunks</dt>
            <dd>
              {provenanceQuery.isLoading
                ? 'Loading…'
                : provenanceQuery.isError
                  ? 'Unavailable'
                  : provenanceQuery.data?.pagination?.total ?? 0}
            </dd>
          </div>
        </dl>

        {sourceFiles.length > 0 && (
          <div className="wizard-subsection">
            <h3>Source files ({sourceFiles.length})</h3>
            <div className="capability-pills">
              {sourceFiles.map((f, i) => (
                <Badge key={i} tone="neutral">
                  {String(f.format || 'FILE')} · {String(f.genomeBuild || '')} ·{' '}
                  {String(f.sha256 || '').slice(0, 12)}…
                </Badge>
              ))}
            </div>
          </div>
        )}
      </details>

      {warnings.length > 0 && (
        <section className="panel compact-panel">
          <div className="eyebrow">INGESTION WARNINGS ({warnings.length})</div>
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
        </section>
      )}

      <details className="panel cases-panel record-details"><summary><span>Analysis readiness</span><Badge tone={readinessQuery.isError?'amber':'neutral'}>{readinessQuery.isLoading?'Checking…':readinessQuery.isError?'Unavailable':`${Object.values(readinessQuery.data||{}).filter(module=>module.status==='READY').length} modules ready`}</Badge></summary>
        <div className="panel-title">
          <div>
            <h2>Profile-specific module readiness</h2>
            <p>
              Ingestion readiness evaluated on this profile&apos;s data. Global backend availability is checked
              separately at analysis execution time.
            </p>
          </div>
        </div>
        {readinessQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : readinessQuery.isError ? (
          <ApiErrorState
            error={readinessQuery.error}
            title="Could not load profile readiness"
            onRetry={() => readinessQuery.refetch()}
          />
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>MODULE</th>
                  <th>READINESS</th>
                  <th>MISSING PREREQUISITES</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(readinessQuery.data || {}).map(([mod, info]) => (
                  <tr key={mod}>
                    <td>
                      <strong>{mod}</strong>
                    </td>
                    <td>
                      <Badge tone={info.status === 'READY' ? 'green' : 'amber'}>{info.status || 'UNKNOWN'}</Badge>
                    </td>
                    <td>{info.missingPrerequisites?.length ? info.missingPrerequisites.join(', ') : 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>



      <ScientificLimitationNote title="Research use only">
        A persisted profile is syntactically normalized, not independently validated for clinical use. Missing metadata
        remains null and restricts downstream clonal or quantitative modules.
      </ScientificLimitationNote>
    </div>
  );
}
