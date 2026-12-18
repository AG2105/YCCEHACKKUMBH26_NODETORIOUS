import { Link, Outlet, useParams } from 'react-router-dom';
import { Dna, FolderOpen } from 'lucide-react';
import ResearchWorkflow from '../components/navigation/ResearchWorkflow';
import RecordNavigation from '../components/navigation/RecordNavigation';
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
    <div className="nested-shell"><ResearchWorkflow current="profile" caseId={profile.caseId} profileId={profileId}/>
      <div className="context-bar panel">
        <div className="context-bar-main">
          <span className="feature-icon">
            <Dna size={18} />
          </span>
          <div>
            <div className="context-meta-row">
              <strong>Profile</strong>
              <code title={profile.profileId}>{profile.sampleMetadata?.[0]?.sampleId||'Mutation profile'}</code>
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

        <RecordNavigation label="Profile sections" primary={[
          {label:'Overview',to:`/app/profiles/${profileId}`},
          {label:'Mutations',to:`/app/profiles/${profileId}/mutations`},
          {label:'Analyses',to:`/app/profiles/${profileId}/analyses`},
        ]} groups={[{label:'Inspect profile',items:[
          {label:'Data Quality',to:`/app/profiles/${profileId}/quality`},
          {label:'Genome Browser',to:`/app/profiles/${profileId}/genome`},
          {label:'Protein Explorer',to:`/app/profiles/${profileId}/proteins`},
        ]}]} action={{label:'New analysis',to:`/app/profiles/${profileId}/analyze`}}/>

      </div>

      <ErrorBoundary>
        <Outlet context={{ profile, researchCase: caseQuery.data || null }} />
      </ErrorBoundary>
    </div>
  );
}
