import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { Activity, Dna } from 'lucide-react';
import { Badge, Button } from '../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound } from '../components/common/StateViews';
import ErrorBoundary from '../components/common/ErrorBoundary';
import {
  useAnalysisStatusQuery,
  useAnalysisSummaryQuery,
  useCancelAnalysisMutation,
  useProfileQuery,
} from '../lib/query/hooks';

function toneForStatus(status) {
  if (status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  return 'amber';
}

export default function AnalysisLayout() {
  const { analysisId } = useParams();
  const statusQuery = useAnalysisStatusQuery(analysisId);
  const analysis = statusQuery.data;
  const summaryQuery = useAnalysisSummaryQuery(analysisId);
  const profileId = analysis?.profileId || summaryQuery.data?.profileId || null;
  const profileQuery = useProfileQuery(profileId);
  const cancelMutation = useCancelAnalysisMutation(analysisId);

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
            </div>
            {profileId && (
              <div className="context-parent">
                <Dna size={13} />
                <Link to={`/app/profiles/${profileId}/analyses`}>
                  Profile {profileId}
                  {profileQuery.data ? ` (${profileQuery.data.mutationCount} mutations)` : ''}
                </Link>
              </div>
            )}
          </div>
          {isActive && (
            <Button
              className="button-outline button-small"
              loading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              Cancel run
            </Button>
          )}
        </div>

        <nav className="subnav" aria-label="Analysis sections">
          <NavLink to={`/app/analyses/${analysisId}/evidence`}>Clinical Evidence</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/signatures`}>Signatures</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/pathways`}>Pathways</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/evolution`}>Evolution</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/resistance`}>Resistance</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/simulator`}>Simulator</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/knowledge-graph`}>Knowledge Graph</NavLink>
          <NavLink to={`/app/analyses/${analysisId}/report`}>Report</NavLink>
        </nav>
      </div>

      <ErrorBoundary>
        <Outlet
          context={{
            analysis,
            summary: summaryQuery.data || null,
            profile: profileQuery.data || null,
            refetchStatus: statusQuery.refetch,
          }}
        />
      </ErrorBoundary>
    </div>
  );
}
