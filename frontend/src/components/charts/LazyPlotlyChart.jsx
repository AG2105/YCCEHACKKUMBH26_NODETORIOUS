import { lazy, Suspense } from 'react';
import { SkeletonBlock } from '../common/StateViews';

const PlotlyChart = lazy(() => import('./PlotlyChart'));

export default function LazyPlotlyChart(props) {
  return (
    <Suspense fallback={<SkeletonBlock rows={3} />}>
      <PlotlyChart {...props} />
    </Suspense>
  );
}
