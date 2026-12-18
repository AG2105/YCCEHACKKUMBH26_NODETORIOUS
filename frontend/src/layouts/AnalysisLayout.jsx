import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { Activity, Dna } from 'lucide-react';
import { Badge } from '../components/ui';
import { useViewMode } from '../features/viewMode/useViewMode';
import { ApiErrorState, PageLoading, ResourceNotFound } from '../components/common/StateViews';
import ErrorBoundary from '../components/common/ErrorBoundary';
import {
  useAnalysisStatusQuery,
  useAnalysisSummaryQuery,
  useProfileQuery,
} from '../lib/query/hooks';
import { useAnalysisEvents } from '../lib/sse';

function toneForStatus(status) {
  if (status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  return 'amber';
}

export default function AnalysisLayout() {
  const { analysisId } = useParams();
  const { isPatientMode } = useViewMode();
  const initialQuery = useAnalysisStatusQuery(analysisId, { poll: false });
  const statusValue = initialQuery.data?.status;
  const { connectionState } = useAnalysisEvents(analysisId, statusValue);

  // Only poll when SSE fell back to 'polling' state (never simultaneously with active SSE).
  const statusQuery = useAnalysisStatusQuery(analysisId, {
    poll: connectionState === 'polling',
  });

  const analysis = statusQuery.data;
  const summaryQuery = useAnalysisSummaryQuery(analysisId);
  const profileId = analysis?.profileId || summaryQuery.data?.profileId || null;
  const profileQuery = useProfileQuery(profileId);

  if (statusQuery.isLoading) {
    return <PageLoading message="Loading analysis run…" />;
  }

  if (statusQuery.isError) {
    if (statusQuery.error?.status === 404) {
      return (
        <ResourceNotFound
          title="Analysis run not found"
          description="This analysis does not exist or belongs to another account."
        />
      );
    }
    return <ApiErrorState error={statusQuery.error} onRetry={() => statusQuery.refetch()} />;
  }

  if (!analysis) return <ResourceNotFound title="Analysis run not found" />;

  const isActive = analysis.status === 'QUEUED' || analysis.status === 'RUNNING';

  return (
    <div className="nested-shell">
      <div className="context-bar panel">
        <div className="context-bar-main">
          <span className="feature-icon">
            <Activity size={18} />
          </span>
          <div>
            <div className="context-meta-row">
              <strong>Analysis</strong>
              <code>{analysis.analysisId}</code>
              <Badge tone={toneForStatus(analysis.status)}>{analysis.status}</Badge>
              {typeof analysis.successfulCoverage === 'number' && (
                <Badge tone="neutral">Coverage {Math.round(analysis.successfulCoverage * 100)}%</Badge>
              )}
              {isActive && connectionState !== 'closed' && (
                <Badge tone={connectionState === 'live' ? 'green' : 'amber'}>SSE: {connectionState}</Badge>
              )}
            </div>
            {profileId && (
              <div className="context-parent">
                <Dna size={13} />
                <Link to={`/app/profiles/${profileId}`}>
                  Profile {profileId}
                  {profileQuery.data ? ` (${profileQuery.data.mutationCount} mutations)` : ''}
                </Link>
              </div>
            )}
          </div>
        </div>

        <nav className="subnav" aria-label="Analysis sections">
          {isPatientMode ? (
            <>
              <NavLink to={`/app/analyses/${analysisId}`} end>
                Plain-Language Summary
              </NavLink>
              <NavLink to={`/app/analyses/${analysisId}/report`}>Printable Summary</NavLink>
            </>
          ) : (
            <>
              <NavLink to={`/app/analyses/${analysisId}`} end>
                Overview
              </NavLink>
              <NavLink to={`/app/analyses/${analysisId}/evidence`}>Clinical Evidence</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/cohorts`}>Cohort Comparison</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/signatures`}>Signatures</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/pathways`}>Pathways</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/evolution`}>Evolution</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/resistance`}>Resistance</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/simulator`}>Simulator</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/digital-twin`}>Digital Twin</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/knowledge-graph`}>Knowledge Graph</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/predictions`}>Predictions</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/counterfactuals`}>Counterfactuals</NavLink>
              <NavLink to={`/app/analyses/${analysisId}/report`}>Report</NavLink>
            </>
          )}
        </nav>
      </div>

      <ErrorBoundary>
        <Outlet
          context={{
            analysis,
            summary: summaryQuery.data || null,
            profile: profileQuery.data || null,
            connectionState,
            refetchStatus: statusQuery.refetch,
          }}
        />
      </ErrorBoundary>
    </div>
  );
}
