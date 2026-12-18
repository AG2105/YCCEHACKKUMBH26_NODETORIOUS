import { lazy, Suspense } from 'react';
import { SkeletonBlock } from '../common/StateViews';

const CytoscapeGraph = lazy(() => import('./CytoscapeGraph'));

export default function LazyCytoscapeGraph(props) {
  return (
    <Suspense fallback={<SkeletonBlock rows={3} />}>
      <CytoscapeGraph {...props} />
    </Suspense>
  );
}
