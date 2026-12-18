import { lazy, Suspense } from 'react';
import { SkeletonBlock } from '../common/StateViews';

const MolstarViewer = lazy(() => import('./MolstarViewer'));

export default function LazyMolstarViewer(props) {
  return (
    <Suspense fallback={<SkeletonBlock rows={4} />}>
      <MolstarViewer {...props} />
    </Suspense>
  );
}
