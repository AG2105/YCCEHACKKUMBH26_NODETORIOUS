import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './features/auth/useAuth';
import { ViewModeProvider } from './features/viewMode/ViewModeContext';
import PublicLayout from './layouts/PublicLayout';
import { PageLoading } from './components/common/StateViews';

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
const ProfileOverviewPage = lazy(() => import('./pages/app/ProfileOverviewPage'));
const ProfileMutationsPage = lazy(() => import('./pages/app/ProfileMutationsPage'));
const ProfileQualityPage = lazy(() => import('./pages/app/ProfileQualityPage'));
const ProfileGenomePage = lazy(() => import('./pages/app/ProfileGenomePage'));
const ProfileProteinsPage = lazy(() => import('./pages/app/ProfileProteinsPage'));
const ProfileAnalysesPage = lazy(() => import('./pages/app/ProfileAnalysesPage'));
const ProfileAnalyzePage = lazy(() => import('./pages/app/ProfileAnalyzePage'));
const AnalysisVisualisersPage = lazy(() => import('./pages/app/AnalysisVisualisersPage'));
const AnalysisClonesPage = lazy(() => import('./pages/app/AnalysisClonesPage'));
const AnalysisOverviewPage = lazy(() => import('./pages/app/AnalysisOverviewPage'));
const AnalysisLiteraturePage = lazy(() => import('./pages/app/AnalysisLiteraturePage'));
const AnalysisEvidencePage = lazy(() => import('./pages/app/AnalysisEvidencePage'));
const AnalysisSignaturesPage = lazy(() => import('./pages/app/AnalysisSignaturesPage'));
const AnalysisPathwaysPage = lazy(() => import('./pages/app/AnalysisPathwaysPage'));
const AnalysisEvolutionPage = lazy(() => import('./pages/app/AnalysisEvolutionPage'));
const AnalysisResistancePage = lazy(() => import('./pages/app/AnalysisResistancePage'));
const AnalysisSimulatorPage = lazy(() => import('./pages/app/AnalysisSimulatorPage'));
const AnalysisKnowledgeGraphPage = lazy(() => import('./pages/app/AnalysisKnowledgeGraphPage'));
const AnalysisReportPage = lazy(() => import('./pages/app/AnalysisReportPage'));
const AnalysisPredictionsPage = lazy(() => import('./pages/app/AnalysisPredictionsPage'));
const AnalysisCounterfactualsPage = lazy(() => import('./pages/app/AnalysisCounterfactualsPage'));
const ModulePlaceholderPage = lazy(() => import('./pages/app/ModulePlaceholderPage'));
const AnalysisCohortsPage = lazy(() => import('./pages/app/AnalysisCohortsPage'));
const ReferenceLibraryPage = lazy(() => import('./pages/app/ReferenceLibraryPage'));
const AssistantPage = lazy(() => import('./pages/app/AssistantPage'));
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
    <ViewModeProvider>
      <Suspense fallback={<PageLoading message="Loading workspace view…" />}>
      <Routes>
        <Route path="/twin-demo" element={<Navigate to="/app" replace />} />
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
          <Route path="cohorts" element={<ReferenceLibraryPage kind="cohorts" />} />
          <Route path="drugs" element={<ReferenceLibraryPage kind="drugs" />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="cases/new" element={<CasesPage openCreate />} />
          <Route path="cases/:caseId" element={<CaseDetailPage />} />
          <Route path="cases/:caseId/upload" element={<CaseUploadPage />} />

          <Route path="profiles/:profileId" element={<ProfileLayout />}>
            <Route index element={<ProfileOverviewPage />} />
            <Route path="mutations" element={<ProfileMutationsPage />} />
            <Route path="quality" element={<ProfileQualityPage />} />
            <Route path="genome" element={<ProfileGenomePage />} />
            <Route path="visualisers" element={<AnalysisVisualisersPage />} />
            <Route path="proteins" element={<ProfileProteinsPage />} />
            <Route path="analyses" element={<ProfileAnalysesPage />} />
            <Route path="analyze" element={<ProfileAnalyzePage />} />
            <Route path="simulator" element={<AnalysisSimulatorPage />} />
            <Route path="evolution" element={<AnalysisEvolutionPage />} />
            <Route path="knowledge-graph" element={<AnalysisKnowledgeGraphPage />} />
            <Route path="signatures" element={<AnalysisSignaturesPage />} />
          </Route>

          <Route path="analyses/:analysisId" element={<AnalysisLayout />}>
            <Route index element={<AnalysisOverviewPage />} />
            <Route path="visualisers" element={<AnalysisVisualisersPage />} />
            <Route path="visualisers/proteins" element={<ProfileProteinsPage />} />
            <Route path="visualisers/genome" element={<ProfileGenomePage />} />
            <Route path="evidence" element={<AnalysisEvidencePage />} />
            <Route path="clones" element={<AnalysisClonesPage />} />
            <Route path="signatures" element={<AnalysisSignaturesPage />} />
            <Route path="pathways" element={<AnalysisPathwaysPage />} />
            <Route path="evolution" element={<AnalysisEvolutionPage />} />
            <Route path="resistance" element={<AnalysisResistancePage />} />
            <Route path="digital-twin" element={<Navigate to="../simulator" replace />} />
            <Route path="simulator" element={<AnalysisSimulatorPage />} />
            <Route path="knowledge-graph" element={<AnalysisKnowledgeGraphPage />} />
            <Route path="report" element={<AnalysisReportPage />} />
            <Route path="predictions" element={<AnalysisPredictionsPage />} />
            <Route path="cohorts" element={<AnalysisCohortsPage />} />
            <Route path="counterfactuals" element={<AnalysisCounterfactualsPage />} />
            <Route path="trials" element={<ModulePlaceholderPage scope="analysis" routeKey="trials" />} />
            <Route path="literature" element={<AnalysisLiteraturePage />} />
          </Route>

          <Route path="settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
    </ViewModeProvider>
  );
}
