import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Dna, FileUp, FolderOpen } from 'lucide-react';
import { Badge, Empty } from '../../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound, SkeletonBlock } from '../../components/common/StateViews';
import { useCaseProfilesQuery, useCaseQuery } from '../../lib/query/hooks';

export default function CaseDetailPage() {
  const { caseId } = useParams();
  const caseQuery = useCaseQuery(caseId);
  const profilesQuery = useCaseProfilesQuery(caseId);

  useEffect(() => {
    document.title = caseQuery.data
      ? `${caseQuery.data.displayLabel} · Helix`
      : 'Research Case · Helix';
  }, [caseQuery.data]);

  if (caseQuery.isLoading) {
    return <PageLoading message="Loading research case…" />;
  }

  if (caseQuery.isError) {
    if (caseQuery.error?.status === 404) {
      return (
        <ResourceNotFound
          title="Research case not found"
          description="This case does not exist or belongs to another account."
        />
      );
    }
    return <ApiErrorState error={caseQuery.error} onRetry={() => caseQuery.refetch()} />;
  }

  const c = caseQuery.data;
  if (!c) return <ResourceNotFound title="Research case not found" />;
  const profiles = profilesQuery.data?.items || [];

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">RESEARCH CASE</div>
          <h1>{c.displayLabel}</h1>
          <p>
            {c.cancerType || 'Cancer context not specified'} ·{' '}
            <Badge tone={c.status === 'ARCHIVED' ? 'neutral' : 'green'}>{c.status || 'Unknown'}</Badge>
          </p>
        </div>
        <Link to={`/app/cases/${caseId}/upload`} className="button">
          <FileUp size={16} /> Upload mutation profile
        </Link>
      </div>

      {c.researchNotes && (
        <div className="panel compact-panel">
          <div className="eyebrow">RESEARCH NOTES</div>
          <p className="notes-text">{c.researchNotes}</p>
        </div>
      )}

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Mutation profiles <span className="count-pill">{profiles.length}</span>
            </h2>
            <p>Select a persisted profile to explore variants or launch analyses.</p>
          </div>
          <Link to={`/app/cases/${caseId}/upload`} className="source-link">
            Import profile <ArrowRight size={14} />
          </Link>
        </div>

        {profilesQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : profilesQuery.isError ? (
          <ApiErrorState error={profilesQuery.error} onRetry={() => profilesQuery.refetch()} />
        ) : !profiles.length ? (
          <Empty icon={FolderOpen} title="No profiles imported yet">
            Upload a MAF, VCF, or VCF.GZ file to create a normalized mutation profile for this case.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>PROFILE ID</th>
                  <th>MUTATIONS</th>
                  <th>BUILD</th>
                  <th>CREATED</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {profiles.map(p => (
                  <tr key={p.profileId}>
                    <td>
                      <Link to={`/app/profiles/${p.profileId}/analyses`} className="case-name">
                        <span className="case-folder">
                          <Dna size={17} />
                        </span>
                        <span>
                          {p.profileId}
                          <small>Persisted profile</small>
                        </span>
                      </Link>
                    </td>
                    <td>{p.mutationCount}</td>
                    <td>
                      <Badge>{p.genomeBuild || 'Unspecified'}</Badge>
                    </td>
                    <td>{new Date(p.createdAt).toLocaleDateString()}</td>
                    <td>
                      <Link
                        to={`/app/profiles/${p.profileId}/analyses`}
                        className="button button-outline button-small"
                      >
                        Open profile <ArrowRight size={14} />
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
