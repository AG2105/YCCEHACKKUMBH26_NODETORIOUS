import { Outlet } from 'react-router-dom';
import ErrorBoundary from '../components/common/ErrorBoundary';

export default function PublicLayout() {
  return (
    <ErrorBoundary>
      <Outlet />
    </ErrorBoundary>
  );
}
