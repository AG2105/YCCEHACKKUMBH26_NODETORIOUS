import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './features/auth/useAuth';
import PublicLayout from './layouts/PublicLayout';
import { PageLoading } from './components/common/StateViews';

const Twin = lazy(() => import('./components/twin/Twin'));
const Landing = lazy(() => import('./pages/Landing'));
const Auth = lazy(() => import('./pages/Auth'));
const Workspace = lazy(() => import('./pages/Workspace'));
const WorkspaceLayout = lazy(() => import('./layouts/WorkspaceLayout'));
const ProfileLayout = lazy(() => import('./layouts/ProfileLayout'));
const AnalysisLayout = lazy(() => import('./layouts/AnalysisLayout'));
const DashboardPage = lazy(() => import('./pages/app/DashboardPage'));
const CasesPage = lazy(() => import('./pages/app/CasesPage'));
const CaseDetailPage = lazy(() => import('./pages/app/CaseDetailPage'));
const CaseUploadPage = lazy(() => import('./pages/app/CaseUploadPage'));
const ProfileAnalysesPage = lazy(() => import('./pages/app/ProfileAnalysesPage'));
const AnalysisEvidencePage = lazy(() => import('./pages/app/AnalysisEvidencePage'));
const ModulePlaceholderPage = lazy(() => import('./pages/app/ModulePlaceholderPage'));
const SettingsPage = lazy(() => import('./pages/app/SettingsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function Protected({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return children;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoading message="Loading workspace view…" />}>
      <Routes>
        <Route path="/twin-demo" element={<Twin demo />} />
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Auth />} />
          <Route path="/register" element={<Auth key="register" register />} />
        </Route>

        <Route
          path="/workspace/*"
          element={
            <Protected>
              <Workspace />
            </Protected>
          }
        />

        <Route
          path="/app"
          element={
            <Protected>
              <WorkspaceLayout />
            </Protected>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="cases" element={<CasesPage />} />
          <Route path="cases/new" element={<CasesPage openCreate />} />
          <Route path="cases/:caseId" element={<CaseDetailPage />} />
          <Route path="cases/:caseId/upload" element={<CaseUploadPage />} />

          <Route path="profiles/:profileId" element={<ProfileLayout />}>
            <Route index element={<Navigate to="analyses" replace />} />
            <Route
              path="mutations"
              element={
                <ModulePlaceholderPage
                  scope="profile"
                  title="Mutation Explorer"
                  phase="FE-03"
                  backendAvailable
                  description="Searchable, filterable, paginated mutation table backed by GET /api/v1/profiles/:profileId/mutations is scheduled for FE-03."
                />
              }
            />
            <Route
              path="quality"
              element={
                <ModulePlaceholderPage
                  scope="profile"
                  title="Data Quality & Readiness"
                  phase="FE-03"
                  backendAvailable
                  description="Validation diagnostics, readiness indicators, and copy-number segment inspection are scheduled for FE-03."
                />
              }
            />
            <Route
              path="genome"
              element={
                <ModulePlaceholderPage
                  scope="profile"
                  title="Genome Browser"
                  phase="FE-07"
                  backendAvailable
                  description="Lazy-loaded IGV.js genomic track viewer backed by GET /api/v1/profiles/:profileId/genome-browser is scheduled for FE-07."
                />
              }
            />
            <Route
              path="proteins"
              element={
                <ModulePlaceholderPage
                  scope="profile"
                  title="Protein Explorer"
                  phase="FE-07"
                  backendAvailable
                  description="Lazy-loaded Mol* 3D structure viewer backed by GET /api/v1/profiles/:profileId/proteins is scheduled for FE-07."
                />
              }
            />
            <Route path="analyses" element={<ProfileAnalysesPage mode="analyses" />} />
            <Route path="analyze" element={<ProfileAnalysesPage mode="analyze" />} />
          </Route>

          <Route path="analyses/:analysisId" element={<AnalysisLayout />}>
            <Route index element={<Navigate to="evidence" replace />} />
            <Route path="evidence" element={<AnalysisEvidencePage />} />
            <Route path="signatures" element={<ModulePlaceholderPage scope="analysis" routeKey="signatures" />} />
            <Route path="pathways" element={<ModulePlaceholderPage scope="analysis" routeKey="pathways" />} />
            <Route path="evolution" element={<ModulePlaceholderPage scope="analysis" routeKey="evolution" />} />
            <Route path="resistance" element={<ModulePlaceholderPage scope="analysis" routeKey="resistance" />} />
            <Route path="simulator" element={<Twin />} />
            <Route
              path="knowledge-graph"
              element={<ModulePlaceholderPage scope="analysis" routeKey="knowledge-graph" />}
            />
            <Route path="report" element={<ModulePlaceholderPage scope="analysis" routeKey="report" />} />
            <Route path="predictions" element={<ModulePlaceholderPage scope="analysis" routeKey="predictions" />} />
            <Route path="cohorts" element={<ModulePlaceholderPage scope="analysis" routeKey="cohorts" />} />
            <Route
              path="counterfactuals"
              element={<ModulePlaceholderPage scope="analysis" routeKey="counterfactuals" />}
            />
            <Route path="trials" element={<ModulePlaceholderPage scope="analysis" routeKey="trials" />} />
            <Route path="literature" element={<ModulePlaceholderPage scope="analysis" routeKey="literature" />} />
          </Route>

          <Route path="settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
