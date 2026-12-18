import { useParams } from 'react-router-dom';
import PubMedResearch from '../../components/PubMedResearch';
export default function AnalysisLiteraturePage() {
  const { analysisId } = useParams();
  return <PubMedResearch key={analysisId} analysisId={analysisId} />;
}
