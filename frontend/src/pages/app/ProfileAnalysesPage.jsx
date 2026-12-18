import { useEffect } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight, Clock3, Dna, Play } from 'lucide-react';
import { Badge, Button, Empty, ErrorNotice } from '../../components/ui';
import { ApiErrorState, PendingFeatureState, SkeletonBlock } from '../../components/common/StateViews';
import { useLaunchClinicalAnalysisMutation, useProfileAnalysesQuery } from '../../lib/query/hooks';

function toneForStatus(status) {
  if (status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  return 'amber';
}

export default function ProfileAnalysesPage({ mode = 'analyses' }) {
  const { profileId } = useParams();
  const { profile } = useOutletContext() || {};
  const navigate = useNavigate();
  const analysesQuery = useProfileAnalysesQuery(profileId);
  const launchMutation = useLaunchClinicalAnalysisMutation(profileId);

  useEffect(() => {
    document.title = mode === 'analyze' ? 'Launch Analysis · Helix' : 'Profile Analyses · Helix';
  }, [mode]);

  async function handleRunClinical() {
    try {
      const run = await launchMutation.mutateAsync();
      navigate(`/app/analyses/${run.analysisId}/evidence`);
    } catch {
      // Error surfaced via launchMutation.error
    }
  }

  const analyses = analysesQuery.data?.items || [];

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">{mode === 'analyze' ? 'ANALYSIS LAUNCHER' : 'PROFILE OVERVIEW'}</div>
          <h1>{mode === 'analyze' ? 'Run clinical evidence pipeline' : 'Analytical runs'}</h1>
          <p>
            {profile
              ? `${profile.mutationCount} mutations ready for evaluation.`
              : 'Launch or inspect persisted analyses for this mutation profile.'}
          </p>
        </div>
        <Button loading={launchMutation.isPending} onClick={handleRunClinical}>
          <Play size={16} /> Run clinical pipeline
        </Button>
      </div>

      <ErrorNotice error={launchMutation.error} />

      {mode === 'analyze' && (
        <PendingFeatureState
          title="Multi-module analysis configurator"
          phase="FE-04"
          backendAvailable
          description="Full module selection (pathways, clonal evolution, resistance forecast, knowledge graph) and live SSE orchestration are scheduled for FE-04. You can launch the clinical evidence pipeline immediately using the button above."
        />
      )}

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Analysis history <span className="count-pill">{analyses.length}</span>
            </h2>
            <p>Open any run to monitor progress or inspect stored evidence.</p>
          </div>
          <span className="queue-inline">
            <Clock3 size={14} /> Worker required for background execution
          </span>
        </div>

        {analysesQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : analysesQuery.isError ? (
          <ApiErrorState error={analysesQuery.error} onRetry={() => analysesQuery.refetch()} />
        ) : !analyses.length ? (
          <Empty icon={Dna} title="No analyses run yet">
            Launch the clinical evidence pipeline above to annotate variants and retrieve CIViC findings.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>ANALYSIS ID</th>
                  <th>STATUS</th>
                  <th>CREATED</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {analyses.map(a => (
                  <tr key={a.analysisId}>
                    <td>
                      <Link to={`/app/analyses/${a.analysisId}/evidence`} className="case-name">
                        <span>
                          {a.analysisId}
                          <small>Click to inspect results</small>
                        </span>
                      </Link>
                    </td>
                    <td>
                      <Badge tone={toneForStatus(a.status)}>{a.status}</Badge>
                    </td>
                    <td>{a.createdAt ? new Date(a.createdAt).toLocaleString() : '—'}</td>
                    <td>
                      <Link
                        to={`/app/analyses/${a.analysisId}/evidence`}
                        className="button button-outline button-small"
                      >
                        Open <ArrowRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
