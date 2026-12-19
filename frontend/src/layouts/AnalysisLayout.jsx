import VisualiserNavigation from '../components/navigation/VisualiserNavigation';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Activity, Dna } from 'lucide-react';
import ResearchWorkflow from '../components/navigation/ResearchWorkflow';
import RecordNavigation from '../components/navigation/RecordNavigation';
import VisualiserControls from '../components/navigation/VisualiserControls';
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
  const [visualiserPanel, setVisualiserPanel] = useState('');
  const visualiserControlRef = useRef(null);
  const { analysisId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname } = location;
  useEffect(() => { if (typeof location.state?.autoResearch === 'boolean') sessionStorage.setItem(`helix.research.preference:${analysisId}`, String(location.state.autoResearch)); }, [analysisId, location.state?.autoResearch]);
  const autoResearch = typeof location.state?.autoResearch === 'boolean' ? location.state.autoResearch : sessionStorage.getItem(`helix.research.preference:${analysisId}`) === 'true';
  const visualiserView = /\/visualisers(?:\/|$)|\/(simulator|knowledge-graph)$/.test(pathname);
  const { isPatientMode } = useViewMode();
  // SSE is the fast path; periodic authoritative reads cover lost terminal events.
  const statusQuery = useAnalysisStatusQuery(analysisId, { poll: 5000 });
  const { connectionState } = useAnalysisEvents(analysisId, statusQuery.data?.status);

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
    <div className="nested-shell"><ResearchWorkflow current={visualiserView ? 'visualisers' : 'analysis'} caseId={profileQuery.data?.caseId||analysis.caseId} profileId={profileId} analysisId={analysisId}/>
      <div className="context-bar panel">
        <div className="context-bar-main">
          <span className="feature-icon">
            <Activity size={18} />
          </span>
          <div>
            <div className="context-meta-row">
              <strong>Analysis</strong>
              <code title={analysis.analysisId}>Run {analysis.analysisId.slice(-8)}</code>
              <Badge tone={toneForStatus(analysis.status)}>{analysis.status}</Badge>
              {typeof analysis.successfulCoverage === 'number' && (
                <Badge tone="neutral">Coverage {Math.round(analysis.successfulCoverage)}%</Badge>
              )}
              {isActive && connectionState !== 'closed' && (
                <Badge tone={connectionState === 'live' ? 'green' : 'amber'}>SSE: {connectionState}</Badge>
              )}
            </div>
            <p className="run-identity">File: {profileQuery.data?.sourceFilename || 'Filename not recorded'} · Sample: {profileQuery.data?.sampleMetadata?.map(s => s.sampleId).join(', ') || 'Unknown'} · Build: {profileQuery.data?.genomeBuild || 'Unknown'}</p>
            {profileId && (
              <div className="context-parent">
                <Dna size={13} />
                <Link to={`/app/profiles/${profileId}`}>
                  Back to profile
                  {profileQuery.data ? ` · ${profileQuery.data.mutationCount} mutations` : ''}
                </Link>
              </div>
            )}
          </div>
        </div>

        <RecordNavigation label="Analysis sections" primary={isPatientMode?[
          {label:'Plain-Language Summary',to:`/app/analyses/${analysisId}`},
          {label:'Printable Summary',to:`/app/analyses/${analysisId}/report`},
          {label:'Visualisers',to:`/app/analyses/${analysisId}/visualisers`},
        ]:[
          {label:'Overview',to:`/app/analyses/${analysisId}`},
          {label:'Signatures',to:`/app/analyses/${analysisId}/signatures`},
          {label:'Pathways',to:`/app/analyses/${analysisId}/pathways`},
          {label:'Clone Tree & Resistance',to:`/app/analyses/${analysisId}/clones`},
          {label:'Evidence',to:`/app/analyses/${analysisId}/evidence`},
        ]} groups={isPatientMode?[]:[
          {label:'Advanced exploration',items:[
            {label:'Visualisers',to:`/app/analyses/${analysisId}/visualisers`},
            {label:'3D Tumour',to:`/app/analyses/${analysisId}/simulator`},
            {label:'Genome Browser',to:`/app/analyses/${analysisId}/visualisers/genome`},
            {label:'Protein Structure',to:`/app/analyses/${analysisId}/visualisers/proteins`},
            {label:'Mutational Signatures',to:`/app/analyses/${analysisId}/signatures`},
            {label:'Pathway Intelligence',to:`/app/analyses/${analysisId}/pathways`},
            {label:'PubMed Literature',to:`/app/analyses/${analysisId}/literature`},
            {label:'Knowledge Graph',to:`/app/analyses/${analysisId}/knowledge-graph`},
          ]},
          {label:'Compare and predict',items:[
            {label:'Cohort Comparison',to:`/app/analyses/${analysisId}/cohorts`},
            {label:'Predictive ML',to:`/app/analyses/${analysisId}/predictions`},
            {label:'Counterfactual Analysis',to:`/app/analyses/${analysisId}/counterfactuals`},
          ]},
          {label:'Tumour research',items:[
              {label:'Resistance Radar',to:`/app/analyses/${analysisId}/resistance`},
          ]},
        ]} action={{label:'Export report',to:`/app/analyses/${analysisId}/report`}}/>
        {visualiserView && <VisualiserNavigation analysisId={analysisId} profileId={profileId} />}

      </div>

      {visualiserView && <VisualiserControls key={`${analysisId}:${profileId}`} analysis={analysis} profile={profileQuery.data} controlRef={visualiserControlRef} panel={visualiserPanel} onPanelChange={setVisualiserPanel} />}
      <ErrorBoundary>
        <Outlet key={`${analysisId}:${profileId}`}
          context={{
            analysis,
            autoResearch,
            openVisualiserPanel: panel => visualiserControlRef.current ? visualiserControlRef.current.open(panel) : navigate(`/app/profiles/${profileId}/${panel === 'configure' ? 'analyze?modules=clonalEvolution' : 'quality'}`),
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
