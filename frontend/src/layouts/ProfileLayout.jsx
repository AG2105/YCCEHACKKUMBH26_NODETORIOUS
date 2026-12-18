import { useRef, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router-dom';
import { Dna, FolderOpen } from 'lucide-react';
import ResearchWorkflow from '../components/navigation/ResearchWorkflow';
import RecordNavigation from '../components/navigation/RecordNavigation';
import VisualiserNavigation from '../components/navigation/VisualiserNavigation';
import VisualiserControls from '../components/navigation/VisualiserControls';
import { Badge } from '../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound } from '../components/common/StateViews';
import ErrorBoundary from '../components/common/ErrorBoundary';
import { useCaseQuery, useProfileQuery } from '../lib/query/hooks';

export default function ProfileLayout() {
  const [visualiserPanel, setVisualiserPanel] = useState('');
  const visualiserControlRef = useRef(null);
  const { profileId } = useParams();
  const { pathname } = useLocation();
  const visualiserView = /\/(visualisers|proteins|genome|simulator|evolution|knowledge-graph|signatures)$/.test(pathname);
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
    <div className="nested-shell"><ResearchWorkflow current={visualiserView ? 'visualisers' : 'profile'} caseId={profile.caseId} profileId={profileId}/>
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

        <>{visualiserView ? <VisualiserNavigation profileId={profileId} /> : <RecordNavigation label="Profile sections" primary={[
          {label:'Overview',to:`/app/profiles/${profileId}`},
          {label:'Mutations',to:`/app/profiles/${profileId}/mutations`},
          {label:'Analyses',to:`/app/profiles/${profileId}/analyses`},
        ]} groups={[{label:'Inspect profile',items:[
          {label:'Data Quality',to:`/app/profiles/${profileId}/quality`},
        ]}]} action={{label:'New analysis',to:`/app/profiles/${profileId}/analyze`}}/>}</>

      </div>

      {visualiserView && <VisualiserControls key={profileId} profile={profile} controlRef={visualiserControlRef} panel={visualiserPanel} onPanelChange={setVisualiserPanel} />}
      <ErrorBoundary>
        <Outlet key={profileId} context={{ profile, openVisualiserPanel: panel => visualiserControlRef.current?.open(panel), researchCase: caseQuery.data || null }} />
      </ErrorBoundary>
    </div>
  );
}
