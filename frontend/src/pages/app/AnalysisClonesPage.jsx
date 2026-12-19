import JourneyRequirements from '../../features/analysis/JourneyRequirements';
import AnalysisEvolutionPage from './AnalysisEvolutionPage';
import AnalysisResistancePage from './AnalysisResistancePage';
export default function AnalysisClonesPage() {
  return <div className="page-stack"><JourneyRequirements modules={['clonalEvolution','resistanceForecast']} title="Clone and resistance requirements" /><AnalysisEvolutionPage /><AnalysisResistancePage /></div>;
}
