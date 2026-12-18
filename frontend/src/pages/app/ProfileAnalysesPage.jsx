import { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight, Clock3, Dna, Play, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, Empty, ErrorNotice } from '../../components/ui';
import { ApiErrorState, SkeletonBlock } from '../../components/common/StateViews';
import { useLaunchClinicalAnalysisMutation, useProfileAnalysesQuery } from '../../lib/query/hooks';

function toneForStatus(status) {
  if (status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  return 'amber';
}

export default function ProfileAnalysesPage() {
  const { profileId } = useParams();
  const { profile } = useOutletContext() || {};
  const navigate = useNavigate();
  const [page, setPage] = useState(1);

  const analysesQuery = useProfileAnalysesQuery(profileId, { page, limit: 20 });
  const launchMutation = useLaunchClinicalAnalysisMutation(profileId);

  useEffect(() => {
    document.title = 'Analysis History · Helix';
  }, []);

  async function handleRunClinical() {
    try {
      const run = await launchMutation.mutateAsync();
      navigate(`/app/analyses/${run.analysisId}/evidence`);
    } catch {
      // Surfaced via launchMutation.error
    }
  }

  const analyses = analysesQuery.data?.items || [];
  const total = analysesQuery.data?.pagination?.total ?? analyses.length;

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">PROFILE ANALYSES</div>
          <h1>Analysis history</h1>
          <p>
            {profile
              ? `${profile.mutationCount} mutations in profile.`
              : 'Launch or inspect persisted analyses for this mutation profile.'}
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/app/profiles/${profileId}/analyze`} className="button button-outline">
            <SlidersHorizontal size={15} /> Configure multi-module run
          </Link>
          <Button loading={launchMutation.isPending} onClick={handleRunClinical}>
            <Play size={16} /> Run clinical pipeline
          </Button>
        </div>
      </div>

      <ErrorNotice error={launchMutation.error} />

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Persisted runs <span className="count-pill">{total}</span>
            </h2>
            <p>Open any run to monitor live progress or inspect stored results.</p>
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
            Configure a multi-module analysis or run the clinical pipeline above.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>ANALYSIS ID</th>
                  <th>MODULES</th>
                  <th>STATUS</th>
                  <th>CREATED</th>
                  <th>COMPLETED</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {analyses.map(a => {
                  const slots = a.slots || a.modules || [];
                  return (
                    <tr key={a.analysisId}>
                      <td>
                        <Link to={`/app/analyses/${a.analysisId}`} className="case-name">
                          <span>
                            {a.analysisId}
                            <small>Open analysis overview</small>
                          </span>
                        </Link>
                      </td>
                      <td>{slots.length ? slots.map(s => s.moduleId).join(', ') : '—'}</td>
                      <td>
                        <Badge tone={toneForStatus(a.status)}>{a.status}</Badge>
                      </td>
                      <td>{a.createdAt ? new Date(a.createdAt).toLocaleString() : '—'}</td>
                      <td>{a.completedAt ? new Date(a.completedAt).toLocaleString() : '—'}</td>
                      <td>
                        <Link
                          to={`/app/analyses/${a.analysisId}`}
                          className="button button-outline button-small"
                        >
                          Open <ArrowRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > 20 && (
          <div className="pagination">
            <span>
              Page {page} of {Math.ceil(total / 20)}
            </span>
            <button type="button" disabled={page === 1} onClick={() => setPage(p => p - 1)}>
              Previous
            </button>
            <button type="button" disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)}>
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
