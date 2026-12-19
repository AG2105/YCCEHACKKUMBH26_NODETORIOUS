import AnalysisJourneyOverview from './AnalysisJourneyOverview';
import AutomaticVisualisers from './AutomaticVisualisers';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Activity, ArrowRight, Check, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../../components/ui';
import { ScientificLimitationNote } from '../../components/common/StateViews';
import { useViewMode } from '../../features/viewMode/useViewMode';
import PatientSummaryView from './PatientSummaryView';
import { useCancelAnalysisMutation, useRetryAnalysisMutation } from '../../lib/query/hooks';

const MODULE_TO_ROUTE = {
  tumorResearch: 'signatures',
  clinicalEvidence: 'evidence',
  cohortComparison: 'cohorts',
  signatures: 'signatures',
  pathways: 'pathways',
  clonalEvolution: 'evolution',
  resistanceForecast: 'resistance',
  simulation: 'simulator',
  knowledgeGraph: 'knowledge-graph',
  prediction: 'predictions',
};

function toneForStatus(status) {
  if (status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  return 'amber';
}

export default function AnalysisOverviewPage() {
  const { analysisId } = useParams();
  const navigate = useNavigate();
  const { isPatientMode } = useViewMode();
  const { analysis, summary, profile, connectionState, refetchStatus } = useOutletContext() || {};

  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancelMutation = useCancelAnalysisMutation(analysisId);
  const retryMutation = useRetryAnalysisMutation(analysisId);

  useEffect(() => {
    document.title = 'Analysis Overview · Helix';
  }, []);

  if (!analysis) return null;
  if (isPatientMode) {
    return <div className="page-stack"><PatientSummaryView analysisId={analysisId} analysis={analysis} profile={profile} /><AutomaticVisualisers /></div>;
  }

  const slots = analysis.slots || analysis.modules || [];
  const isActive = analysis.status === 'QUEUED' || analysis.status === 'RUNNING';
  const hasFailedSlot = slots.some(s => s.status === 'FAILED' && s.retryEligible !== false);
  const canRetry = !isActive && analysis.status !== 'CANCELLED' && !analysis.requiresRecovery && hasFailedSlot;

  const progressPct =
    typeof analysis.progress === 'number'
      ? Math.round(analysis.progress * (analysis.progress <= 1 ? 100 : 1))
      : null;

  async function handleRetry() {
    try {
      const nextRun = await retryMutation.mutateAsync({});
      if (nextRun?.analysisId && nextRun.analysisId !== analysisId) {
        navigate(`/app/analyses/${nextRun.analysisId}`);
      } else {
        refetchStatus?.();
      }
    } catch {
      // Surfaced via retryMutation.error
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">ANALYSIS ORCHESTRATION</div>
          <h1>Analysis overview</h1>
          <p>
            Run <code>{analysis.analysisId}</code> ·{' '}
            <Badge tone={toneForStatus(analysis.status)}>{analysis.status}</Badge>{' '}
            {connectionState && connectionState !== 'closed' && (
              <Badge tone={connectionState === 'live' ? 'green' : 'amber'}>Stream: {connectionState}</Badge>
            )}
          </p>
        </div>
        <div className="page-actions">
          <Button className="button-outline button-small" onClick={() => refetchStatus?.()}>
            <RefreshCw size={15} /> Refresh
          </Button>
          {isActive && !confirmCancel && (
            <Button className="button-outline button-small" onClick={() => setConfirmCancel(true)}>
              <XCircle size={15} /> Cancel run
            </Button>
          )}
          {canRetry && (
            <Button className="button-small" loading={retryMutation.isPending} onClick={handleRetry}>
              <RotateCcw size={15} /> Retry failed modules
            </Button>
          )}
          <Link to={`/app/analyses/${analysisId}/report`} className="button button-outline button-small">
            Research report <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {confirmCancel && isActive && (
        <div className="info-notice module-notice-warn" role="alert">
          <span>Confirm cancellation of this active analysis run?</span>
          <div className="page-actions">
            <Button
              className="button-small"
              loading={cancelMutation.isPending}
              onClick={async () => {
                await cancelMutation.mutateAsync();
                setConfirmCancel(false);
              }}
            >
              Confirm cancel
            </Button>
            <Button className="button-outline button-small" onClick={() => setConfirmCancel(false)}>
              Keep running
            </Button>
          </div>
        </div>
      )}

      <AutomaticVisualisers />
      <details className="panel compact-panel"><summary>Analysis requirements and execution details</summary>
      <AnalysisJourneyOverview />
      <ErrorNotice error={cancelMutation.error || retryMutation.error} />

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>EXECUTION PROGRESS</span>
            <Activity size={17} />
          </div>
          <strong>{progressPct !== null ? `${progressPct}%` : isActive ? 'Running…' : analysis.status}</strong>
          <p>{isActive && progressPct === null ? 'Analysis in progress' : 'Persisted run state'}</p>
        </div>

        <div className="stat-card">
          <div>
            <span>SUCCESSFUL COVERAGE</span>
            <Check size={17} />
          </div>
          <strong>
            {typeof analysis.successfulCoverage === 'number'
              ? `${Math.round(analysis.successfulCoverage)}%`
              : '—'}
          </strong>
          <p>Separate from execution progress</p>
        </div>

        <div className="stat-card">
          <div>
            <span>PROFILE CONTEXT</span>
            <Activity size={17} />
          </div>
          <strong>{summary?.mutationOverview?.mutationCount ?? profile?.mutationCount ?? '—'}</strong>
          <p>
            {analysis.profileId ? (
              <Link to={`/app/profiles/${analysis.profileId}`} className="source-link">
                Open profile
              </Link>
            ) : (
              'Profile'
            )}
          </p>
        </div>
      </div>

      <section className="panel compact-panel">
        <div className="eyebrow">TIMESTAMPS & METADATA</div>
        <dl className="meta-grid">
          <div>
            <dt>Created</dt>
            <dd>{analysis.createdAt ? new Date(analysis.createdAt).toLocaleString() : '—'}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd>{analysis.startedAt ? new Date(analysis.startedAt).toLocaleString() : '—'}</dd>
          </div>
          <div>
            <dt>Completed</dt>
            <dd>{analysis.completedAt ? new Date(analysis.completedAt).toLocaleString() : '—'}</dd>
          </div>
          <div>
            <dt>Recovery required</dt>
            <dd>{analysis.requiresRecovery ? 'Yes (expired lease)' : 'No'}</dd>
          </div>
        </dl>
      </section>



      <details className="panel cases-panel"><summary>Technical execution details</summary>
        <div className="panel-title">
          <div>
            <h2>
              Module execution slots <span className="count-pill">{slots.length}</span>
            </h2>
            <p>Each module reports its own execution status, skip reason, and artifact availability.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="case-table">
            <thead>
              <tr>
                <th>MODULE</th>
                <th>VERSION</th>
                <th>STATUS</th>
                <th>DIAGNOSTIC / REUSE</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {slots.map(s => {
                const routeSuffix = MODULE_TO_ROUTE[s.moduleId];
                const errText = s.errors?.[0]?.message || s.errors?.[0]?.code;
                return (
                  <tr key={s.moduleId}>
                    <td>
                      <strong>{s.moduleId}</strong>
                    </td>
                    <td>{s.moduleVersion || '—'}</td>
                    <td>
                      <Badge tone={toneForStatus(s.status)}>{s.status}</Badge>
                    </td>
                    <td>
                      {s.reusedFrom
                        ? `Reused from ${s.reusedFrom}`
                        : s.skipReason || errText || (s.status === 'COMPLETED' ? 'Artifact ready' : '—')}
                    </td>
                    <td>
                      {routeSuffix && (
                        <Link
                          to={`/app/analyses/${analysisId}/${routeSuffix}`}
                          className="button button-outline button-small"
                        >
                          Inspect <ArrowRight size={13} />
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <ScientificLimitationNote title="Execution semantics">
        A completed run with skipped or failed slots indicates partial coverage, not universal scientific success.
      </ScientificLimitationNote>
      </details>
    </div>
  );
}
