import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, FolderOpen, Plus, RefreshCw, Search } from 'lucide-react';
import { Badge, Button, Empty } from '../../components/ui';
import { ApiErrorState, SkeletonBlock } from '../../components/common/StateViews';
import CaseCreateModal from '../../features/cases/CaseCreateModal';
import { useCasesQuery } from '../../lib/query/hooks';

export default function CasesPage({ openCreate = false }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ACTIVE');
  const [sort, setSort] = useState('-createdAt');
  const [cancerInput, setCancerInput] = useState('');
  const [cancerFilter, setCancerFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const casesQuery = useCasesQuery({ page, limit: 10, status, cancerType: cancerFilter, sort });

  useEffect(() => {
    document.title = openCreate ? 'New Case · Helix' : 'Research Cases · Helix';
  }, [openCreate]);

  const modalOpen = openCreate || showCreate;
  const cases = casesQuery.data?.items || [];
  const total = casesQuery.data?.pagination?.total || 0;

  function handleCreated(created) {
    setShowCreate(false);
    casesQuery.refetch();
    navigate(`/app/cases/${created.caseId}`);
  }

  function applyCancerFilter(e) {
    e.preventDefault();
    setPage(1);
    setCancerFilter(cancerInput.trim());
  }

  function clearCancerFilter() {
    setCancerInput('');
    setCancerFilter('');
    setPage(1);
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">WORKSPACE CASES</div>
          <h1>Research cases</h1>
          <p>Organize genomic profiles and analytical runs by research investigation.</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus size={16} /> New case
        </Button>
      </div>

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              {status === 'ARCHIVED' ? 'Archived cases' : 'Active cases'} <span className="count-pill">{total}</span>
            </h2>
            <p>Filter by status, exact cancer type, or sort order via backend query parameters.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => casesQuery.refetch()}
            aria-label="Refresh cases"
          >
            <RefreshCw size={17} />
          </button>
        </div>

        <div className="case-filters">
          <form className="cancer-filter-form" onSubmit={applyCancerFilter}>
            <div className="search-input">
              <Search size={15} />
              <input
                aria-label="Filter by exact cancer type"
                value={cancerInput}
                onChange={e => setCancerInput(e.target.value)}
                placeholder="Exact cancer type (e.g. melanoma)…"
              />
            </div>
            <Button type="submit" className="button-outline button-small">
              Filter
            </Button>
            {cancerFilter && (
              <button type="button" className="text-link-btn" onClick={clearCancerFilter}>
                Clear
              </button>
            )}
          </form>

          <div className="filter-selects">
            <label className="inline-select">
              Status
              <select
                aria-label="Case status filter"
                value={status}
                onChange={e => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </label>

            <label className="inline-select">
              Sort
              <select
                aria-label="Sort cases"
                value={sort}
                onChange={e => {
                  setSort(e.target.value);
                  setPage(1);
                }}
              >
                <option value="-createdAt">Newest first</option>
                <option value="createdAt">Oldest first</option>
                <option value="displayLabel">Label A–Z</option>
                <option value="-displayLabel">Label Z–A</option>
              </select>
            </label>
          </div>
        </div>

        {casesQuery.isLoading ? (
          <SkeletonBlock rows={4} />
        ) : casesQuery.isError ? (
          <ApiErrorState error={casesQuery.error} onRetry={() => casesQuery.refetch()} />
        ) : !cases.length ? (
          <Empty
            icon={FolderOpen}
            title={cancerFilter || status === 'ARCHIVED' ? 'No matching cases' : 'A clean slate for your next discovery'}
          >
            {cancerFilter
              ? `No ${status.toLowerCase()} cases match exact cancer type "${cancerFilter}".`
              : status === 'ARCHIVED'
                ? 'No archived research cases in this workspace.'
                : 'Create your first case, then import a mutation profile to start exploring.'}
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>CASE</th>
                  <th>CANCER CONTEXT</th>
                  <th>CREATED</th>
                  <th>UPDATED</th>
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
                    <td>{c.updatedAt ? new Date(c.updatedAt).toLocaleDateString() : '—'}</td>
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

        {total > 10 && (
          <div className="pagination">
            <span>
              Page {page} of {Math.ceil(total / 10)}
            </span>
            <button type="button" disabled={page === 1} onClick={() => setPage(p => p - 1)}>
              Previous
            </button>
            <button type="button" disabled={page * 10 >= total} onClick={() => setPage(p => p + 1)}>
              Next
            </button>
          </div>
        )}
      </section>

      {modalOpen && (
        <CaseCreateModal
          onClose={() => {
            setShowCreate(false);
            if (openCreate) navigate('/app/cases');
          }}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}
