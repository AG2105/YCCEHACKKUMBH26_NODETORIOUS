import RecordNavigation from './RecordNavigation';
import { visualiserViews, visualiserUrl } from './visualiserRoutes';

export default function VisualiserNavigation({ analysisId, profileId }) {
  return <RecordNavigation label="Visualiser sections" primary={visualiserViews.map(view => ({ label: view.label, to: visualiserUrl(view, { analysisId, profileId }) }))} groups={[]} />;
}
