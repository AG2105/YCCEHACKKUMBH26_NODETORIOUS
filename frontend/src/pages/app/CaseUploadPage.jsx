import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import {
  ApiErrorState,
  CapabilityUnavailableState,
  PageLoading,
  ResourceNotFound,
} from '../../components/common/StateViews';
import IngestionWizard from '../../features/ingestion/IngestionWizard';
import { useCaseQuery } from '../../lib/query/hooks';

export default function CaseUploadPage() {
  const { caseId } = useParams();
  const navigate = useNavigate();
  const caseQuery = useCaseQuery(caseId);

  useEffect(() => {
    document.title = 'Genomic Ingestion · Helix';
  }, []);

  if (caseQuery.isLoading) return <PageLoading message="Loading case…" />;
  if (caseQuery.isError) {
    if (caseQuery.error?.status === 404) {
      return <ResourceNotFound title="Research case not found" />;
    }
    return <ApiErrorState error={caseQuery.error} onRetry={() => caseQuery.refetch()} />;
  }

  const researchCase = caseQuery.data;
  if (!researchCase) return <ResourceNotFound title="Research case not found" />;

  if (researchCase.status === 'ARCHIVED') {
    return (
      <div className="page-stack">
        <div className="page-title">
          <div>
            <div className="eyebrow">GENOMIC INGESTION</div>
            <h1>Imports locked</h1>
            <p>Case: {researchCase.displayLabel}</p>
          </div>
          <Link to={`/app/cases/${caseId}`} className="button button-outline">
            <ArrowLeft size={16} /> Back to case
          </Link>
        </div>
        <CapabilityUnavailableState
          title="Archived case cannot accept imports"
          state="disabled"
          reason="This research case is archived. The backend rejects new profile uploads with HTTP 409."
        />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">GENOMIC INGESTION WIZARD</div>
          <h1>Import mutation profile</h1>
          <p>Case: {researchCase.displayLabel}</p>
        </div>
        <Link to={`/app/cases/${caseId}`} className="button button-outline">
          <ArrowLeft size={16} /> Back to case
        </Link>
      </div>

      <IngestionWizard
        researchCase={researchCase}
        onPersisted={(res, run) => {
          if (run?.analysisId) {
            navigate(`/app/analyses/${encodeURIComponent(run.analysisId)}`);
            return;
          }
          navigate(`/app/cases/${caseId}?profile=${encodeURIComponent(res.profile.profileId)}`);
        }}
      />
    </div>
  );
}
