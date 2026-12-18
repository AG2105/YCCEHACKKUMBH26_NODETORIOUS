import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronRight,
  CircleHelp,
  Dna,
  Database,
  FileBarChart2,
  FileCheck2,
  FlaskConical,
  FolderOpen,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Microscope,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { Brand } from '../components/ui';
import ErrorBoundary from '../components/common/ErrorBoundary';
import { useAuth } from '../features/auth/useAuth';
import { useViewMode } from '../features/viewMode/useViewMode';
import { useCapabilitiesQuery } from '../lib/query/hooks';
import { resolveModuleCapability } from '../features/capabilities/capabilityRegistry';

function buildBreadcrumbs(pathname, params) {
  const crumbs = [{ label: 'Workspace', to: '/app' }];
  if (pathname.startsWith('/app/cases/new')) {
    crumbs.push({ label: 'Cases', to: '/app/cases' });
    crumbs.push({ label: 'New case' });
  } else if (params.caseId) {
    crumbs.push({ label: 'Cases', to: '/app/cases' });
    crumbs.push({ label: params.caseId.slice(0, 14) + '…', to: `/app/cases/${params.caseId}` });
    if (pathname.endsWith('/upload')) crumbs.push({ label: 'Upload' });
  } else if (pathname.startsWith('/app/cases')) {
    crumbs.push({ label: 'Research Cases' });
  } else if (params.profileId) {
    crumbs.push({ label: `Profile ${params.profileId.slice(0, 12)}…`, to: `/app/profiles/${params.profileId}/mutations` });
    const leaf = pathname.split('/').pop();
    const map = {
      mutations: 'Mutation Explorer',
      quality: 'Data Quality',
      genome: 'Genome Browser',
      proteins: 'Protein Explorer',
      analyses: 'Analyses',
      analyze: 'Launch Analysis',
    };
    if (map[leaf]) crumbs.push({ label: map[leaf] });
  } else if (params.analysisId) {
    crumbs.push({ label: `Analysis ${params.analysisId.slice(0, 12)}…`, to: `/app/analyses/${params.analysisId}/evidence` });
    const leaf = pathname.split('/').pop();
    const map = {
      signatures: 'Mutational Signatures',
      pathways: 'Pathway Intelligence',
      evolution: 'Tumour Evolution',
      resistance: 'Resistance Radar',
      simulator: 'Simulation Laboratory',
      'knowledge-graph': 'Knowledge Graph',
      evidence: 'Clinical Evidence',
      report: 'Research Report',
      predictions: 'Predictive ML',
      cohorts: 'Cohort Comparison',
      counterfactuals: 'Counterfactuals',
      trials: 'Clinical Trials',
      literature: 'Literature',
    };
    if (map[leaf]) crumbs.push({ label: map[leaf] });
  } else if (pathname === '/app/cohorts' || pathname === '/app/drugs') {
    crumbs.push({label: pathname.endsWith('cohorts') ? 'Cancer cohorts' : 'Drug intelligence'});
  } else if (pathname.startsWith('/app/settings')) {
    crumbs.push({ label: 'Settings' });
  } else {
    crumbs.push({ label: 'Dashboard' });
  }
  return crumbs;
}

export default function WorkspaceLayout() {
  const { user, logout } = useAuth();
  const { isPatientMode, canSwitchMode, setViewMode } = useViewMode();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const params = useParams();
  const { data: capabilities, isError: capError, isLoading: capLoading } = useCapabilitiesQuery();

  const activeProfileId = params.profileId || null;
  const activeAnalysisId = params.analysisId || null;
  const crumbs = buildBreadcrumbs(location.pathname, params);

  const capCtx = { capabilities, isError: capError, isLoading: capLoading };

  function closeMobile() {
    setSidebarOpen(false);
  }

  function renderProfileLink(pathSuffix, label, Icon) {
    if (!activeProfileId) {
      return (
        <span className="nav-disabled" title="Select a mutation profile first">
          <Icon size={17} />
          <span className="nav-label">{label}</span>
          <small className="nav-hint">Select profile</small>
        </span>
      );
    }
    return (
      <NavLink to={`/app/profiles/${activeProfileId}${pathSuffix ? `/${pathSuffix}` : ''}`} end={!pathSuffix} onClick={closeMobile}>
        <Icon size={17} />
        <span className="nav-label">{label}</span>
      </NavLink>
    );
  }

  function renderAnalysisLink(pathSuffix, label, Icon, { checkCapability = true } = {}) {
    const cap = checkCapability ? resolveModuleCapability(pathSuffix, capCtx) : { state: 'available' };
    const isBlocked = checkCapability && ['disabled', 'unregistered', 'unavailable'].includes(cap.state);

    if (!activeAnalysisId) {
      return (
        <span
          className="nav-disabled"
          title={isBlocked ? cap.reason : 'Open an analysis run first'}
        >
          <Icon size={17} />
          <span className="nav-label">{label}</span>
          <small className="nav-hint">{isBlocked ? 'Unavailable' : 'Select analysis'}</small>
        </span>
      );
    }

    return (
      <NavLink
        to={`/app/analyses/${activeAnalysisId}${pathSuffix ? `/${pathSuffix}` : ''}`}
        end={!pathSuffix}
        onClick={closeMobile}
        className={({ isActive }) => `${isActive ? 'active' : ''} ${isBlocked ? 'nav-muted' : ''}`.trim()}
        title={isBlocked ? cap.reason : label}
      >
        <Icon size={17} />
        <span className="nav-label">{label}</span>
        {isBlocked && <small className="nav-hint">Off</small>}
      </NavLink>
    );
  }

  return (
    <div className={`workspace ${collapsed ? 'workspace-collapsed' : ''}`}>
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''} ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="sidebar-brand-row">
          <Brand light compact={collapsed} />
          <button
            type="button"
            className="collapse-toggle"
            onClick={() => setCollapsed(v => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <div className="sidebar-scroll">
          <span className="sidebar-caption">WORKSPACE</span>
          <nav aria-label="Workspace navigation">
            <NavLink to="/app" end onClick={closeMobile}>
              <LayoutDashboard size={17} />
              <span className="nav-label">Dashboard</span>
            </NavLink>
            <NavLink to="/app/cases" onClick={closeMobile}>
              <FolderOpen size={17} />
              <span className="nav-label">Research Cases</span>
            </NavLink>
          </nav>

          {isPatientMode ? (
            <>
              <span className="sidebar-caption">PATIENT GUIDE</span>
              <nav aria-label="Patient guide navigation">
                {renderAnalysisLink('', 'Plain-Language Summary', BookOpen, { checkCapability: false })}
                {renderProfileLink('proteins', 'Protein Region', SlidersHorizontal)}
                {renderAnalysisLink('report', 'Printable Summary', FileBarChart2, { checkCapability: false })}
              </nav>
            </>
          ) : (
            <>
              <span className="sidebar-caption">REFERENCE LIBRARIES</span>
              <nav aria-label="Reference libraries">
                <NavLink to="/app/cohorts" onClick={closeMobile}><Database size={17}/><span className="nav-label">Cancer cohorts</span></NavLink>
                <NavLink to="/app/drugs" onClick={closeMobile}><FlaskConical size={17}/><span className="nav-label">Drug intelligence</span></NavLink>
              </nav>

              <span className="sidebar-caption">GENOMIC EXPLORATION</span>
              <nav aria-label="Genomic exploration navigation">
                {renderProfileLink('', 'Profile Overview', Dna)}
                {renderProfileLink('mutations', 'Mutation Explorer', Microscope)}
                {renderProfileLink('quality', 'Data Quality', FileCheck2)}
                {renderProfileLink('genome', 'Genome Browser', Activity)}
                {renderProfileLink('proteins', 'Protein Explorer', SlidersHorizontal)}
              </nav>

              <span className="sidebar-caption">ANALYTICS</span>
              <nav aria-label="Analytics navigation">
                {renderAnalysisLink('', 'Analysis Overview', BarChart3, { checkCapability: false })}
                {renderAnalysisLink('signatures', 'Mutational Signatures', Activity)}
                {renderAnalysisLink('pathways', 'Pathway Intelligence', Network)}
                {renderAnalysisLink('evolution', 'Tumour Evolution', GitBranch)}
                {renderAnalysisLink('resistance', 'Resistance Radar', Radar)}
                {renderAnalysisLink('predictions', 'Predictive ML', Activity)}
              </nav>

              <span className="sidebar-caption">RESEARCH LAB</span>
              <nav aria-label="Research lab navigation">
                {renderAnalysisLink('simulator', 'Simulation Laboratory', FlaskConical)}
                {renderAnalysisLink('knowledge-graph', 'Knowledge Graph', Network)}
                {renderAnalysisLink('evidence', 'Clinical Evidence', BookOpen)}
                {renderAnalysisLink('cohorts', 'Cohort Comparison', Database)}
                {renderAnalysisLink('counterfactuals', 'Counterfactuals', SlidersHorizontal)}
                {renderAnalysisLink('report', 'Research Report', FileBarChart2, { checkCapability: false })}
              </nav>
            </>
          )}

          <span className="sidebar-caption">ACCOUNT</span>
          <nav aria-label="Account navigation">
            <NavLink to="/app/settings" onClick={closeMobile}>
              <Settings size={17} />
              <span className="nav-label">Settings</span>
            </NavLink>
            <button type="button" className="sidebar-signout" onClick={logout}>
              <LogOut size={17} />
              <span className="nav-label">Sign out</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-bottom">
          <div className="research-note">
            <ShieldCheck size={18} />
            <strong>Research use only.</strong>
            <p>Trace findings to sources. Keep uncertainty visible.</p>
          </div>
          <a className="sidebar-help" href="https://docs.civicdb.org" target="_blank" rel="noreferrer">
            <CircleHelp size={16} /> CIViC docs <ChevronRight size={14} />
          </a>
          <div className="user-block">
            <span className="user-avatar">{user?.name?.slice(0, 1).toUpperCase() || 'R'}</span>
            <div>
              <strong>{user?.name || 'Researcher'}</strong>
              <span>{user?.email || ''}</span>
            </div>
            <button type="button" onClick={logout} aria-label="Sign out">
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="workspace-main">
        <header className="workspace-header">
          <button
            type="button"
            className="mobile-menu"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={20} />
          </button>

          <nav className="breadcrumb" aria-label="Breadcrumb">
            {crumbs.map((c, idx) => (
              <span key={`${c.label}-${idx}`} className="breadcrumb-item">
                {idx > 0 && <ChevronRight size={13} />}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <strong>{c.label}</strong>}
              </span>
            ))}
          </nav>

          {canSwitchMode ? (
            <div
              role="group"
              aria-label="Workspace view mode"
              style={{ display: 'inline-flex', gap: 4, border: '1px solid var(--border, #d8e1db)', borderRadius: 999, padding: 2 }}
            >
              <button
                type="button"
                onClick={() => setViewMode('clinician')}
                style={{
                  border: 'none',
                  borderRadius: 999,
                  padding: '4px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: !isPatientMode ? '#284e3a' : 'transparent',
                  color: !isPatientMode ? '#ffffff' : 'inherit',
                }}
              >
                Doctor / Research
              </button>
              <button
                type="button"
                onClick={() => setViewMode('patient')}
                style={{
                  border: 'none',
                  borderRadius: 999,
                  padding: '4px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: isPatientMode ? '#284e3a' : 'transparent',
                  color: isPatientMode ? '#ffffff' : 'inherit',
                }}
              >
                Patient Guide
              </button>
            </div>
          ) : (
            <span className={`badge ${isPatientMode ? 'badge-amber' : 'badge-green'}`}>
              {isPatientMode ? 'Patient Account' : 'Doctor / Research'}
            </span>
          )}

          <span className="environment-label">
            <span className="live-dot" /> {isPatientMode ? 'EDUCATIONAL GUIDE' : 'RESEARCH USE ONLY'}
          </span>

          <Link to="/app/settings" className="header-avatar" title="Account & capabilities">
            {user?.name?.slice(0, 1).toUpperCase() || 'R'}
          </Link>
        </header>

        <main className="workspace-content">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
          <footer className="workspace-footer">
            <span>
              helix. <span>For research exploration only.</span>
            </span>
            <span>Grounded in evidence. Open to questions.</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
