import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom';
import { ArrowRight, Bot, ChevronRight, Command, Database, Dna, FlaskConical, FolderOpen, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, ShieldCheck, X } from 'lucide-react';
import ErrorBoundary from '../components/common/ErrorBoundary';
import CaseAssistantPanel from '../features/assistant/CaseAssistantPanel';
import { useAuth } from '../features/auth/useAuth';
import {useViewMode} from '../features/viewMode/useViewMode';
import { filterNavigation, navigationGroups, resolveNavigation } from '../features/navigation/workspaceNavigation';
import { useAnalysisStatusQuery, useProfileQuery } from '../lib/query/hooks';
import './Workspace.css';
function breadcrumbs(pathname, params) {
  const out = [{
    label: 'Workspace',
    to: '/app'
  }];
  if (params.caseId) {
    out.push({
      label: 'Research Cases',
      to: '/app/cases'
    }, {
      label: params.caseId.slice(0, 16) + '…',
      to: `/app/cases/${params.caseId}`
    });
    if (pathname.endsWith('/upload')) out.push({
      label: 'Import profile'
    });
  } else if (params.profileId) {
    out.push({
      label: 'Profile',
      to: `/app/profiles/${params.profileId}`
    });
    const view = navigationGroups.flatMap(g => g.items).find(item => item.context === 'profile' && resolveNavigation(item, params).to === pathname);
    out.push({
      label: view?.label || (pathname.includes('/visualisers') ? pathname.endsWith('/proteins') ? 'Protein structure' : pathname.endsWith('/genome') ? 'Genome browser' : 'Visualisers' : 'Overview')
    });
  } else if (params.analysisId) {
    out.push({
      label: 'Analysis',
      to: `/app/analyses/${params.analysisId}`
    });
    const view = navigationGroups.flatMap(g => g.items).find(item => item.context === 'analysis' && resolveNavigation(item, params).to === pathname);
    out.push({
      label: view?.label || (pathname.includes('/visualisers') ? pathname.endsWith('/proteins') ? 'Protein structure' : pathname.endsWith('/genome') ? 'Genome browser' : 'Visualisers' : 'Overview')
    });
  } else out.push({
    label: pathname.startsWith('/app/assistant') ? 'Case Assistant' : pathname.startsWith('/app/settings') ? 'Setup' : pathname.startsWith('/app/cases/new') ? 'New research case' : pathname.startsWith('/app/cases') ? 'Research Cases' : pathname === '/app/cohorts' ? 'Cancer cohorts' : pathname === '/app/drugs' ? 'Drug intelligence' : 'Dashboard'
  });
  return out;
}
function ConsoleBrand({
  compact
}) {
  return <Link to="/" className="console-brand" aria-label="Helixa home"><span className="console-brand-symbol"><Dna size={23} strokeWidth={1.5} /></span>{!compact && <span>HELIXA<small>RESEARCH WORKSPACE</small></span>}</Link>;
}
function ViewFinder({
  onClose,
  context,
  patientMode
}) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  const groups = filterNavigation(query, context, {patientMode});
  return <dialog ref={dialog} className="console-finder" onCancel={onClose} onClick={event => {
    if (event.target === event.currentTarget) onClose();
  }}><div className="console-finder-search"><Search size={20} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} aria-label="Find a workspace view" placeholder="Where would you like to go?" /><button type="button" className="icon-button" onClick={onClose} aria-label="Close view finder"><X size={18} /></button></div><div className="console-finder-results">{groups.length ? groups.map(group => <section key={group.id}><h2>{group.label}</h2>{group.items.map(item => {
          const content = <><item.icon size={17} /><span>{item.label}</span>{item.hint && <small>{item.hint}</small>}<ArrowRight size={14} /></>;
          return item.href ? <a key={item.label} href={item.href} target="_blank" rel="noreferrer" onClick={onClose}>{content}</a> : <Link key={item.label} to={item.to} state={{
            workspaceContext: context
          }} onClick={onClose}>{content}</Link>;
        })}</section>) : <p className="console-search-empty">No views found. Try “cohort”, “genome”, or “simulation”.</p>}</div><div className="console-finder-footer"><span>Jump to a view without changing your research data.</span><kbd>esc</kbd> to close</div></dialog>;
}
export default function WorkspaceLayout() {
  const {
    user,
    logout
  } = useAuth();
  const {isPatientMode,canSwitchMode,setViewMode}=useViewMode();
  const location = useLocation(),
    params = useParams();
  const [sidebarOpen, setSidebarOpen] = useState(false),
    [collapsed, setCollapsed] = useState(false),
    [finderOpen, setFinderOpen] = useState(false),
    [assistantOpen, setAssistantOpen] = useState(false);
  const profileContextQuery = useProfileQuery(params.profileId || null);
  const analysisContextQuery = useAnalysisStatusQuery(params.analysisId || null);
  const context = {
    ...location.state?.workspaceContext,
    ...(params.caseId ? {
      caseId: params.caseId,
      profileId: null,
      analysisId: null
    } : {}),
    ...(params.profileId ? {
      ...(profileContextQuery.data?.caseId ? { caseId: profileContextQuery.data.caseId } : {}),
      profileId: params.profileId,
      analysisId: null
    } : {}),
    ...(params.analysisId ? {
      ...(analysisContextQuery.data?.caseId ? { caseId: analysisContextQuery.data.caseId } : {}),
      analysisId: params.analysisId
    } : {})
  };
  const crumbs = breadcrumbs(location.pathname, params);
  useEffect(() => {
    function keys(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setFinderOpen(open => !open);
      }
      if (event.key === 'Escape') setSidebarOpen(false);
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  function closeMobile() {
    setSidebarOpen(false);
  }
  function placeNavTooltip(event) {
    const bounds=event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--nav-tooltip-top', `${bounds.top+bounds.height/2}px`);
  }
  function navLink(to, label, Icon, end = false) {
    return <NavLink to={to} end={end} className={({
      isActive
    }) => isActive || to === '/app/cases' && (params.profileId || params.analysisId) ? 'active' : undefined} state={{
      workspaceContext: context
    }} onClick={closeMobile} aria-label={collapsed ? label : undefined} onMouseEnter={placeNavTooltip} onFocus={placeNavTooltip}><Icon size={18} /><span className="nav-label">{label}</span>{collapsed&&<span className="console-nav-tooltip" aria-hidden="true">{label}</span>}</NavLink>;
  }
  return <div className={`workspace helixa-console ${collapsed ? 'workspace-collapsed' : ''}`}>
  <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''} ${collapsed ? 'sidebar-collapsed' : ''}`}>
   <div className="sidebar-brand-row"><ConsoleBrand compact={collapsed} /><button type="button" className="collapse-toggle" onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button></div>
   <div className="sidebar-scroll"><span className="sidebar-caption">WORKSPACE</span><nav aria-label="Workspace navigation">{navLink('/app', 'Dashboard', LayoutDashboard, true)}{navLink('/app/cases', 'Research Cases', FolderOpen)}{navLink(context.caseId ? `/app/assistant?caseId=${encodeURIComponent(context.caseId)}` : '/app/assistant', 'Case Assistant', Bot)}</nav>
    {!isPatientMode&&<><span className="sidebar-caption">REFERENCE LIBRARIES</span><nav aria-label="Reference libraries">{navLink('/app/cohorts', 'Cancer cohorts', Database)}{navLink('/app/drugs', 'Drug intelligence', FlaskConical)}</nav></>}
        <span className="sidebar-caption">WORKSPACE TOOLS</span><nav aria-label="Account navigation">{navLink('/app/settings', 'Settings', Settings)}</nav>
    {!collapsed && <div className="console-context-tip"><Dna size={20} /><strong>Your next discovery starts here.</strong><p>Open a case to explore a profile. Follow one path: case, profile, then analysis.</p><Link to="/app/cases">Open a case <ArrowRight size={13} /></Link></div>}
   </div>
   <div className="sidebar-bottom"><div className="console-research-scope"><ShieldCheck size={15} /><span>Research use only</span></div><div className="user-block"><span className="user-avatar">{user?.name?.slice(0, 1).toUpperCase() || 'R'}</span><div><strong>{user?.name || 'Researcher'}</strong><span>{user?.email || ''}</span></div><button type="button" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div></div>
  </aside>
  {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close navigation" onClick={closeMobile} />}
  <div className="workspace-main"><header className="workspace-header"><button type="button" className="mobile-menu" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button><nav className="breadcrumb" aria-label="Breadcrumb">{crumbs.map((c, index) => <span key={`${c.label}-${index}`} className="breadcrumb-item">{index > 0 && <ChevronRight size={13} />}<span>{c.to ? <Link to={c.to}>{c.label}</Link> : <strong>{c.label}</strong>}</span></span>)}</nav><button type="button" className="console-search-trigger" onClick={() => setFinderOpen(true)}><Search size={16} /><span>Find a view or tool…</span><kbd><Command size={10} /> K</kbd></button><div className="console-header-actions"><button type="button" className="button button-outline button-small" onClick={() => setAssistantOpen(v => !v)} style={{ gap: 6 }}><Bot size={15} /> Ask Case AI</button>{canSwitchMode?<label className="console-view-mode"><select aria-label="Workspace view mode" value={isPatientMode?'patient':'clinician'} onChange={event=>setViewMode(event.target.value)}><option value="clinician">Doctor / Research</option><option value="patient">Patient Guide</option></select></label>:<span className="console-role-badge">{isPatientMode?'Patient Guide':'Doctor / Research'}</span>}<Link className="console-create" to="/app/cases/new" aria-label="Create research case" title="New research case"><Plus size={20} /></Link><Link className="console-setup-button" to="/app/settings" state={{
            workspaceContext: context
          }} aria-label="Open setup" title="Setup"><Settings size={19} /></Link><Link to="/app/settings#research-account" state={{
            workspaceContext: context
          }} className="header-avatar" title="Account & capabilities">{user?.name?.slice(0, 1).toUpperCase() || 'R'}</Link></div></header>
   <main className="workspace-content"><ErrorBoundary><Outlet context={{
            navigationContext: context
          }} /></ErrorBoundary><footer className="workspace-footer"><span>HELIXA <span>From data to discovery.</span></span><span>For research exploration only.</span></footer></main>
  </div>{finderOpen && <ViewFinder patientMode={isPatientMode} context={context} onClose={() => setFinderOpen(false)} />}
  {assistantOpen && (
    <aside
      aria-label="Case RAG Assistant Drawer"
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        width: 'min(480px, 100vw)',
        zIndex: 60,
        background: '#ffffff',
        borderLeft: '1px solid #e0e8f2',
        boxShadow: '-12px 0 36px rgba(21, 45, 72, 0.14)',
        display: 'flex',
        flexDirection: 'column',
        padding: 18,
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Bot size={18} color="#298ff0" />
          <strong style={{ fontSize: 15, color: '#183c61' }}>Helixa Case RAG Assistant</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link
            to={context.caseId ? `/app/assistant?caseId=${encodeURIComponent(context.caseId)}` : '/app/assistant'}
            className="source-link"
            onClick={() => setAssistantOpen(false)}
            style={{ fontSize: 11 }}
          >
            Full view
          </Link>
          <button
            type="button"
            className="icon-button"
            aria-label="Close Case AI drawer"
            onClick={() => setAssistantOpen(false)}
          >
            <X size={17} />
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <CaseAssistantPanel
          preferredCaseId={context.caseId || null}
          preferredAnalysisId={context.analysisId || null}
          compact
        />
      </div>
    </aside>
  )}
 </div>;
}
