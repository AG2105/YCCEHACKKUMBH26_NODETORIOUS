import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ErrorNotice } from '../../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound } from '../../components/common/StateViews';
import UploadProfilePanel from '../../features/ingestion/UploadProfilePanel';
import { useCaseQuery, useUploadProfileMutation } from '../../lib/query/hooks';

export default function CaseUploadPage() {
  const { caseId } = useParams();
  const navigate = useNavigate();
  const caseQuery = useCaseQuery(caseId);
  const uploadMutation = useUploadProfileMutation(caseId);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    document.title = 'Upload Mutation Profile · Helix';
  }, []);

  if (caseQuery.isLoading) return <PageLoading message="Loading case…" />;
  if (caseQuery.isError) {
    if (caseQuery.error?.status === 404) {
      return <ResourceNotFound title="Research case not found" />;
    }
    return <ApiErrorState error={caseQuery.error} onRetry={() => caseQuery.refetch()} />;
  }

  async function handleUpload(file, genomeBuild, selectedSample) {
    setNotice('');
    try {
      const data = await uploadMutation.mutateAsync({ file, genomeBuild, selectedSample });
      setNotice(
        data.duplicate
          ? 'Existing matching profile selected. Redirecting…'
          : 'Mutation profile imported. Redirecting…',
      );
      navigate(`/app/profiles/${data.profile.profileId}/analyses`);
    } catch {
      // Handled by uploadMutation.error
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">GENOMIC INGESTION</div>
          <h1>Upload mutation profile</h1>
          <p>Case: {caseQuery.data?.displayLabel || caseId}</p>
        </div>
        <Link to={`/app/cases/${caseId}`} className="button button-outline">
          <ArrowLeft size={16} /> Back to case
        </Link>
      </div>

      <ErrorNotice error={uploadMutation.error} />
      {notice && (
        <div className="info-notice" role="status">
          <span>{notice}</span>
        </div>
      )}

      <UploadProfilePanel
        onUpload={handleUpload}
        busy={uploadMutation.isPending}
        uploading={uploadMutation.isPending}
      />
    </div>
  );
}
