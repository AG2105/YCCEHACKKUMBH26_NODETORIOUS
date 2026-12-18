import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FolderOpen, Plus, ShieldCheck } from 'lucide-react';
import { Badge, Empty } from '../../components/ui';
import { ApiErrorState, SkeletonBlock } from '../../components/common/StateViews';
import { useAuth } from '../../features/auth/useAuth';
import { useCapabilitiesQuery, useCasesQuery } from '../../lib/query/hooks';

export default function DashboardPage() {
  const { user } = useAuth();
  const casesQuery = useCasesQuery({ page: 1, limit: 5 });
  const capQuery = useCapabilitiesQuery();

  useEffect(() => {
    document.title = 'Dashboard · Helix';
  }, []);

  const cases = casesQuery.data?.items || [];
  const totalCases = casesQuery.data?.pagination?.total ?? null;
  const activeModules = capQuery.data?.modules?.filter(m => m.available) || [];
  const gatedOrOff = capQuery.data?.modules?.filter(m => !m.available) || [];

  return (
    <div className="page-stack">
      <div className="page-title console-dashboard-title">
        <div>
          <div className="eyebrow">HELIXA RESEARCH WORKSPACE</div>
          <h1>Welcome back, {user?.name?.split(' ')[0] || 'Researcher'}.</h1>
          <p>Select a research case to inspect mutation profiles, run analyses, and trace evidence.</p>
        </div>
        <Link to="/app/cases/new" className="button">
          <Plus size={16} /> New research case
        </Link>
      </div>

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>ACTIVE RESEARCH CASES</span>
            <FolderOpen size={18} />
          </div>
          <strong>{casesQuery.isLoading ? '…' : totalCases !== null ? totalCases : '—'}</strong>
          <p>{casesQuery.isError ? 'Could not load case count' : 'Owned by your research account'}</p>
        </div>

        <div className="stat-card">
          <div>
            <span>AVAILABLE ANALYSIS MODULES</span>
            <ShieldCheck size={18} />
          </div>
          <strong>{capQuery.isLoading ? '…' : capQuery.isError ? '—' : activeModules.length}</strong>
          <p>
            {capQuery.isError
              ? 'Capability manifest unavailable'
              : `${gatedOrOff.length} gated or unregistered`}
          </p>
        </div>

        <div className="stat-card">
          <div>
            <span>ENVIRONMENT SCOPE</span>
            <ShieldCheck size={18} />
          </div>
          <strong>Research</strong>
          <p>For research exploration only. Not clinical advice.</p>
        </div>
      </div>

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Recent research cases {totalCases !== null && <span className="count-pill">{totalCases}</span>}
            </h2>
            <p>Open a case to manage genomic profiles and launch analyses.</p>
          </div>
          <Link to="/app/cases" className="source-link">
            View all cases <ArrowRight size={14} />
          </Link>
        </div>

        {casesQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : casesQuery.isError ? (
          <ApiErrorState error={casesQuery.error} onRetry={() => casesQuery.refetch()} />
        ) : !cases.length ? (
          <Empty icon={FolderOpen} title="No research cases yet">
            Create your first research case to import a MAF, VCF, or VCF.GZ mutation profile.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>CASE</th>
                  <th>CANCER CONTEXT</th>
                  <th>CREATED</th>
                  <th>STATUS</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cases.map(c => (
                  <tr key={c.caseId}>
                    <td>
                      <Link to={`/app/cases/${c.caseId}`} className="case-name">
                        <span className="case-folder">
                          <FolderOpen size={17} />
                        </span>
                        <span>
                          {c.displayLabel}
                          <small>{c.caseId}</small>
                        </span>
                      </Link>
                    </td>
                    <td>{c.cancerType || 'Not specified'}</td>
                    <td>{new Date(c.createdAt).toLocaleDateString()}</td>
                    <td>
                      <Badge tone={c.status === 'ARCHIVED' ? 'neutral' : 'green'}>
                        {c.status || 'Unknown'}
                      </Badge>
                    </td>
                    <td>
                      <Link to={`/app/cases/${c.caseId}`} className="icon-button" aria-label={`Open ${c.displayLabel}`}>
                        <ArrowRight size={17} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel compact-panel">
        <div className="panel-title">
          <div>
            <h2>Analysis service availability</h2>
            <p>Available tools and services for this research workspace.</p>
          </div>
          <Link to="/app/settings" className="source-link">
            Full manifest
          </Link>
        </div>
        {capQuery.isLoading ? (
          <SkeletonBlock rows={2} />
        ) : capQuery.isError ? (
          <ApiErrorState
            error={capQuery.error}
            title="Could not verify backend capabilities"
            onRetry={() => capQuery.refetch()}
          />
        ) : (
          <div className="capability-pills">
            {capQuery.data.modules.map(m => (
              <Badge key={m.id} tone={m.available ? 'green' : 'amber'}>
                {m.id}: {m.available ? 'active' : 'unavailable'}
              </Badge>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
