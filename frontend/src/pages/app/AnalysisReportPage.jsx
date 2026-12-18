import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownToLine, FileBarChart2, Printer } from 'lucide-react';
import { Badge, Button, SourceLink } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import { downloadJson, session } from '../../lib/api';
import { useViewMode } from '../../features/viewMode/useViewMode';
import { useAnalysisReportQuery } from '../../lib/query/hooks';

export default function AnalysisReportPage() {
  const { analysisId } = useParams();
  const { isPatientMode } = useViewMode();
  const reportQuery = useAnalysisReportQuery(analysisId);

  async function handleDownloadPdf() {
    const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
    const token = session.get();
    const res = await fetch(`${base}/analyses/${analysisId}/report/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oncology-board-report-${analysisId.replace(':', '-')}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    document.title = 'Research Report · Helix';
  }, []);

  if (reportQuery.isLoading) return <SkeletonBlock rows={5} />;
  if (reportQuery.isError) {
    return (
      <ApiErrorState
        error={reportQuery.error}
        title={
          reportQuery.error?.status === 413
            ? 'Consolidated report exceeds 32 MiB limit'
            : 'Could not load consolidated report'
        }
        onRetry={() => reportQuery.refetch()}
      />
    );
  }

  const payload = reportQuery.data;
  if (!payload) return null;

  const { result, case: researchCase, readiness, runStatus, moduleStates, simulation } = payload;

  return (
    <div className="page-stack report-page">
      <div className="page-title">
        <div>
          <div className="eyebrow">CONSOLIDATED RESEARCH REPORT</div>
          <h1>Analysis Report</h1>
          <p>
            Run status: <Badge tone="green">{runStatus}</Badge> · Aggregate v1 status:{' '}
            <Badge tone={result?.status === 'COMPLETED' ? 'green' : 'amber'}>{result?.status}</Badge>
          </p>
        </div>
        <div className="page-actions">
          <Button className="button-outline button-small" onClick={() => window.print()}>
            <Printer size={15} /> Print view
          </Button>
          <Button className="button-outline button-small" onClick={handleDownloadPdf}>
            <ArrowDownToLine size={15} /> Export PDF
          </Button>
          {!isPatientMode && (
            <Button
              className="button-small"
              onClick={() => downloadJson(payload, `helix-report-${analysisId.replace(':', '-')}.json`)}
            >
              <ArrowDownToLine size={15} /> Export JSON
            </Button>
          )}
        </div>
      </div>

      <div className="info-notice" role="status">
        <FileBarChart2 size={16} />
        <span>
          <strong>Export scope:</strong>{' '}
          {isPatientMode
            ? 'Simplified educational summary view. Discuss all findings with your oncologist.'
            : 'Backend provides consolidated JSON and PDF research reports. Use Print view for local browser printing.'}
        </span>
      </div>

      {/* Table of contents */}
      <nav className="panel compact-panel" aria-label="Report contents">
        <div className="eyebrow">TABLE OF CONTENTS</div>
        <div className="capability-pills">
          <a href="#report-case" className="source-link">1. Case & Profile</a>
          <a href="#report-modules" className="source-link">2. Module States</a>
          <a href="#report-quality" className="source-link">3. Data Quality & Readiness</a>
          <a href="#report-provenance" className="source-link">4. Provenance & Limitations</a>
        </div>
      </nav>

      <section id="report-case" className="panel compact-panel">
        <div className="eyebrow">1. CASE & PROFILE OVERVIEW</div>
        <dl className="meta-grid">
          <div>
            <dt>Research case</dt>
            <dd>{researchCase?.displayLabel || '—'}</dd>
          </div>
          <div>
            <dt>Cancer context</dt>
            <dd>{researchCase?.cancerType || 'Not specified'}</dd>
          </div>
          <div>
            <dt>Mutations</dt>
            <dd>{result?.mutationOverview?.mutationCount ?? '—'}</dd>
          </div>
          <div>
            <dt>Genome builds</dt>
            <dd>{result?.mutationOverview?.genomeBuilds?.join(', ') || '—'}</dd>
          </div>
        </dl>
      </section>

      <section id="report-modules" className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>2. Module execution states</h2>
            <p>Unrequested sections are marked NOT_REQUESTED with null data.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="case-table">
            <thead>
              <tr>
                <th>MODULE</th>
                <th>STATUS</th>
                <th>SKIP / ERROR</th>
                <th>REUSE ORIGIN</th>
              </tr>
            </thead>
            <tbody>
              {(moduleStates || []).map(m => (
                <tr key={m.module}>
                  <td>
                    <strong>{m.module}</strong>
                  </td>
                  <td>
                    <Badge tone={m.status === 'COMPLETED' ? 'green' : m.status === 'FAILED' ? 'red' : 'amber'}>
                      {m.status}
                    </Badge>
                  </td>
                  <td>{m.skipReason || m.errors?.[0]?.message || '—'}</td>
                  <td>{m.reusedFrom || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {simulation && (
          <div className="compact-panel">
            <Badge tone="amber">Simulation sidecar present</Badge>{' '}
            <Link to={`/app/analyses/${analysisId}/simulator`} className="source-link">
              Open Simulation Laboratory
            </Link>
          </div>
        )}
      </section>

      <section id="report-quality" className="panel compact-panel">
        <div className="eyebrow">3. DATA QUALITY & PROFILE READINESS</div>
        <p className="notes-text">
          Accepted records: {result?.dataQuality?.acceptedCount ?? '—'} / {result?.dataQuality?.recordCount ?? '—'} ·
          Rejected: {result?.dataQuality?.rejectedCount ?? '—'}
        </p>
        {readiness && (
          <div className="capability-pills">
            {Object.entries(readiness).map(([k, v]) => (
              <Badge key={k} tone={v.status === 'READY' ? 'green' : 'amber'}>
                {k}: {v.status}
              </Badge>
            ))}
          </div>
        )}
      </section>

      <section id="report-provenance" className="panel compact-panel">
        <div className="eyebrow">4. PROVENANCE & SOURCES</div>
        <div className="capability-pills">
          {(result?.provenance?.sources || []).map((s, i) => (
            <span key={i} className="badge badge-neutral">
              {s.database || 'Source'} {s.url && <SourceLink href={s.url}>ref</SourceLink>}
            </span>
          ))}
        </div>
        <ScientificLimitationNote title="Research-only report">
          This consolidated report does not compute an overall cancer risk score or clinical treatment recommendation.
        </ScientificLimitationNote>
      </section>
    </div>
  );
}
