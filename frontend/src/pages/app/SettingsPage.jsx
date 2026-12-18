import { useEffect } from 'react';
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

  useEffect(() => {
    document.title = 'Settings · Helix';
  }, []);

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">ACCOUNT & SYSTEM</div>
          <h1>Workspace settings</h1>
          <p>Account identity, research-use-only scope, and live backend capability manifest.</p>
        </div>
        <Button className="button-outline" onClick={logout}>
          <LogOut size={16} /> Sign out
        </Button>
      </div>

      <section className="panel compact-panel">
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
            <p>Authenticated via session-scoped bearer JWT.</p>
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

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>Backend capability manifest</h2>
            <p>
              Live response from <code>GET /api/v1/capabilities</code>. External provider health is not assumed unless
              verified at execution time.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => capQuery.refetch()}
            aria-label="Refresh capabilities"
          >
            <RefreshCw size={17} />
          </button>
        </div>

        {capQuery.isLoading ? (
          <SkeletonBlock rows={4} />
        ) : capQuery.isError ? (
          <ApiErrorState
            error={capQuery.error}
            title="Capabilities unavailable"
            onRetry={() => capQuery.refetch()}
          />
        ) : (
          <>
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
                  {capQuery.data.modules.map(m => (
                    <tr key={m.id}>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {capQuery.data.signatureGate && (
              <div className="info-notice settings-note">
                <ShieldCheck size={16} />
                <span>
                  <strong>Signature gate:</strong> {capQuery.data.signatureGate}
                </span>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
