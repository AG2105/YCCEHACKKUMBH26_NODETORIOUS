import { Navigate, useParams } from 'react-router-dom';

export default function AnalysisVisualisersPage() {
  const { analysisId, profileId } = useParams();
  return <Navigate replace to={analysisId ? `/app/analyses/${analysisId}/simulator` : `/app/profiles/${profileId}/proteins`} />;
}
