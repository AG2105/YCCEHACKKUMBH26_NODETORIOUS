import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { Dna, FolderOpen } from 'lucide-react';
import { Badge } from '../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound } from '../components/common/StateViews';
import ErrorBoundary from '../components/common/ErrorBoundary';
import { useCaseQuery, useProfileQuery } from '../lib/query/hooks';

export default function ProfileLayout() {
  const { profileId } = useParams();
  const profileQuery = useProfileQuery(profileId);
  const profile = profileQuery.data;
  const caseQuery = useCaseQuery(profile?.caseId);

  if (profileQuery.isLoading) {
    return <PageLoading message="Loading mutation profile…" />;
  }

  if (profileQuery.isError) {
    if (profileQuery.error?.status === 404) {
      return (
        <ResourceNotFound
          title="Mutation profile not found"
          description="This profile does not exist or belongs to another account."
        />
      );
    }
    return <ApiErrorState error={profileQuery.error} onRetry={() => profileQuery.refetch()} />;
  }

  if (!profile) return <ResourceNotFound title="Mutation profile not found" />;

  return (
    <div className="nested-shell">
      <div className="context-bar panel">
        <div className="context-bar-main">
          <span className="feature-icon">
            <Dna size={18} />
          </span>
          <div>
            <div className="context-meta-row">
              <strong>Profile</strong>
              <code>{profile.profileId}</code>
              <Badge tone="green">{profile.mutationCount} mutations</Badge>
              {profile.genomeBuild && <Badge>{profile.genomeBuild}</Badge>}
            </div>
            {profile.caseId && (
              <div className="context-parent">
                <FolderOpen size={13} />
                <Link to={`/app/cases/${profile.caseId}`}>
                  {caseQuery.data?.displayLabel || profile.caseId}
                </Link>
              </div>
            )}
          </div>
        </div>

        <nav className="subnav" aria-label="Profile sections">
          <NavLink to={`/app/profiles/${profileId}`} end>
            Overview
          </NavLink>
          <NavLink to={`/app/profiles/${profileId}/mutations`}>Mutations</NavLink>
          <NavLink to={`/app/profiles/${profileId}/quality`}>Quality</NavLink>
          <NavLink to={`/app/profiles/${profileId}/genome`}>Genome</NavLink>
          <NavLink to={`/app/profiles/${profileId}/proteins`}>Proteins</NavLink>
          <NavLink to={`/app/profiles/${profileId}/analyses`}>Analyses</NavLink>
          <NavLink to={`/app/profiles/${profileId}/analyze`}>Analyze</NavLink>
        </nav>
      </div>

      <ErrorBoundary>
        <Outlet context={{ profile, researchCase: caseQuery.data || null }} />
      </ErrorBoundary>
    </div>
  );
}
