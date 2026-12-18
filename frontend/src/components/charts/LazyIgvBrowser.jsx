import { lazy, Suspense } from 'react';
import { SkeletonBlock } from '../common/StateViews';

const IgvBrowser = lazy(() => import('./IgvBrowser'));

export default function LazyIgvBrowser(props) {
  return (
    <Suspense fallback={<SkeletonBlock rows={4} />}>
      <IgvBrowser {...props} />
    </Suspense>
  );
}
