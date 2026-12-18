import { useEffect, useState } from 'react';
import { Link, useLocation, useOutletContext } from 'react-router-dom';
import { Search, ArrowUpRight, ChevronRight, Settings } from 'lucide-react';
import { filterNavigation } from '../../features/navigation/workspaceNavigation';
import { LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import { ApiErrorState, SkeletonBlock } from '../../components/common/StateViews';
import { useAuth } from '../../features/auth/useAuth';
import { useViewMode } from '../../features/viewMode/useViewMode';
import { useCapabilitiesQuery } from '../../lib/query/hooks';
export default function SettingsPage() {
  const { user, logout } = useAuth();
  const { isPatientMode, canSwitchMode, setViewMode } = useViewMode();
  const capQuery = useCapabilitiesQuery();
  const {
    navigationContext = {}
  } = useOutletContext() || {};
  const [query, setQuery] = useState('');
  const location = useLocation();
  const groups = filterNavigation(query, navigationContext, {patientMode:isPatientMode});
  useEffect(() => {
    if (location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({
        block: 'start'
      });
    }
  }, [location.hash]);
  useEffect(() => {
    document.title = 'Settings · Helix';
  }, []);
  return <div className="page-stack console-setup-page">
      <div className="console-setup-heading"><div><div className="eyebrow">YOUR WORKSPACE, ORGANIZED</div><h1><Settings size={26} /> Setup</h1><p>Find the right tool. Keep your research moving.</p></div><label className="console-setup-search"><Search size={18} /><input aria-label="Search setup" placeholder="Search setup, views and tools" value={query} onChange={event => setQuery(event.target.value)} />{query && <button type="button" onClick={() => setQuery('')}>Clear</button>}</label></div>
      <div className="console-setup-context"><ShieldCheck size={15} /><span>{navigationContext.analysisId ? 'Analysis tools open in your current research run.' : navigationContext.profileId ? 'Profile tools open in your selected mutation profile.' : 'Open a research case to use tools that need a profile or analysis.'}</span><Link to="/app/cases">Research cases <ChevronRight size={13} /></Link></div>
      <div className="console-setup-grid">{groups.map(group => <section className="console-setup-card" key={group.id}><div className="console-setup-card-heading"><span><group.icon size={21} /></span><div><h2>{group.label}</h2><p>{group.description}</p></div></div><div className="console-setup-card-links">{group.items.map(item => {
            const contents = <><span>{item.label}</span>{item.hint ? <small>{item.hint}</small> : item.href ? <ArrowUpRight size={14} /> : <ChevronRight size={14} />}</>;
            return item.href ? <a key={item.label} href={item.href} target="_blank" rel="noreferrer">{contents}</a> : item.anchor ? <a key={item.label} href={`#${item.anchor}`} onClick={() => setQuery('')}>{contents}</a> : <Link key={item.label} to={item.to} state={{
              workspaceContext: navigationContext
            }}>{contents}</Link>;
          })}</div></section>)}</div>
      {!groups.length && <div className="panel console-no-matches"><Search size={26} /><h2>No matching tools</h2><p>Try searching for a profile, cohort, or analysis view.</p></div>}
      {!query && <>
      <section className="panel compact-panel" id="research-account">
        <div className="panel-title">
          <div>
            <h2>Workspace perspective</h2>
            <p>
              {canSwitchMode
                ? 'Switch between the full clinical/research decision board and the plain-language patient guide.'
                : 'Your workspace view is assigned by your account role in the database.'}
            </p>
          </div>
          <Badge tone={isPatientMode ? 'amber' : 'green'}>
            {isPatientMode ? 'Patient Guide' : 'Doctor / Research'}
          </Badge>
        </div>
        {canSwitchMode ? (
          <div className="page-actions">
            <Button
              className={!isPatientMode ? 'button-small' : 'button-outline button-small'}
              onClick={() => setViewMode('clinician')}
            >
              Doctor / Research Board
            </Button>
            <Button
              className={isPatientMode ? 'button-small' : 'button-outline button-small'}
              onClick={() => setViewMode('patient')}
            >
              Everyday / Patient Guide
            </Button>
          </div>
        ) : (
          <p className="muted-note">
            Signed in as a <strong>{isPatientMode ? 'Patient' : 'Doctor / Researcher'}</strong> account. To use the
            other view, sign in with an account registered under that role.
          </p>
        )}
      </section>

      <section className="panel compact-panel">
        <div className="panel-title">
          <div>
            <h2>Research account</h2>
            <p>Your account and research workspace details.</p>
          </div>
          <Badge tone="green">{user?.provider || 'local'}</Badge>
        </div>
        <dl className="meta-grid">
          <div>
            <dt>Name</dt>
            <dd>{user?.name || '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user?.email || '—'}</dd>
          </div>
          <div>
            <dt>Account role</dt>
            <dd>{user?.role === 'doctor' ? 'Doctor / Researcher' : 'Patient'}</dd>
          </div>
          <div>
            <dt>Environment scope</dt>
            <dd>Research exploration only (not for clinical diagnosis or treatment)</dd>
          </div>
        </dl>
      </section>

      <section className="panel cases-panel" id="capabilities">
        <div className="panel-title">
          <div>
            <h2>Backend capability manifest</h2>
            <p>
              Available analysis services for this workspace. Some modules need additional data or reference resources before they can run.
            </p>
          </div>
          <button type="button" className="icon-button" onClick={() => capQuery.refetch()} aria-label="Refresh capabilities">
            <RefreshCw size={17} />
          </button>
        </div>

        {capQuery.isLoading ? <SkeletonBlock rows={4} /> : capQuery.isError ? <ApiErrorState error={capQuery.error} title="Capabilities unavailable" onRetry={() => capQuery.refetch()} /> : <>
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>MODULE</th>
                    <th>VERSION</th>
                    <th>STATUS</th>
                    <th>DEPENDENCIES</th>
                  </tr>
                </thead>
                <tbody>
                  {capQuery.data.modules.map(m => <tr key={m.id}>
                      <td>
                        <strong>{m.id}</strong>
                      </td>
                      <td>{m.moduleVersion || 'unregistered'}</td>
                      <td>
                        <Badge tone={m.available ? 'green' : 'amber'}>
                          {m.available ? 'Active' : 'Unavailable'}
                        </Badge>
                      </td>
                      <td>{m.hardDependencies?.length ? m.hardDependencies.join(', ') : 'None'}</td>
                    </tr>)}
                </tbody>
              </table>
            </div>

            {capQuery.data.signatureGate && <div className="info-notice settings-note">
                <ShieldCheck size={16} />
                <span>
                  <strong>Signature gate:</strong> {capQuery.data.signatureGate}
                </span>
              </div>}
          </>}
      </section>
      <div className="console-settings-signout"><Button className="button-outline" onClick={logout}><LogOut size={16} /> Sign out</Button></div>
      </>}
    </div>;
}
