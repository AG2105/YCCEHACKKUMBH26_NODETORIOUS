import PubMedResearch from '../../components/PubMedResearch';
import { useEffect, useState } from 'react';
import { useOutletContext, useParams, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import EvidenceBoard from '../../components/EvidenceBoard';
import { ErrorNotice, SourceLink } from '../../components/ui';
import { ModuleStatusNotice, ScientificLimitationNote } from '../../components/common/StateViews';
import { api } from '../../lib/api';
import { analysisFailure, clinicalReportFailure, clinicalEvidenceFailure } from '../../lib/analysisStatus';
import { queryKeys } from '../../lib/query/keys';
import { useUserScope } from '../../lib/query/hooks';

export default function AnalysisEvidencePage() {
  const { analysisId } = useParams();
  const location = useLocation();
  const { analysis, autoResearch } = useOutletContext() || {};
  const scope = useUserScope();
  const [saved, setSaved] = useState(null);
  const [savedError, setSavedError] = useState(null);

  useEffect(() => {
    document.title = 'Clinical Evidence · Helix';
  }, []);

  const isRunning = analysis?.status === 'QUEUED' || analysis?.status === 'RUNNING';
  const slots = analysis?.slots || analysis?.modules || [];
  const clinicalSlot = slots.find(s => s.moduleId === 'clinicalEvidence');
  const slotDone = !clinicalSlot || ['COMPLETED', 'FAILED'].includes(clinicalSlot.status);

  const reportQuery = useQuery({
    queryKey: queryKeys.analysisClinicalEvidence(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/clinical-evidence`, { signal }),
    enabled: Boolean(analysisId && analysis && !isRunning && slotDone),
    retry: false,
  });

  async function loadSavedEvidence() {
    setSavedError(null);
    try {
      const data = await api(`/analyses/${analysisId}/results/clinicalEvidence`);
      setSaved(data);
    } catch (err) {
      setSavedError(err);
    }
  }

  const report = reportQuery.data || null;
  const isMissingReportError = reportQuery.isError && [404, 409].includes(reportQuery.error?.status);
  const unexpectedError = savedError || (reportQuery.isError && !isMissingReportError ? reportQuery.error : null);

  let infoNotice = '';
  if (isMissingReportError && analysis) {
    if (analysis.status === 'CANCELLED') {
      infoNotice = 'Evaluation cancelled.';
    } else if (analysis.status === 'COMPLETED') {
      infoNotice =
        'Analysis completed. The detailed clinical report is unavailable for this run; you can load saved evidence below.';
    } else {
      infoNotice = analysisFailure(analysis, report).message;
    }
  }

  const reportFailure = clinicalReportFailure(report) || clinicalEvidenceFailure(report);
  const failure = reportFailure || (analysis ? analysisFailure(analysis, report) : null);
  const savedRecords = Array.isArray(saved?.result?.data) ? saved.result.data : null;

  return (
    <div className="page-stack">
      <ErrorNotice error={unexpectedError} onDismiss={() => setSavedError(null)} />

      {isRunning && (
        <div className="info-notice" role="status">
          <LoaderCircle size={16} className="spin" />
          <span>
            {analysis.status === 'QUEUED'
              ? 'Your analysis is queued and starts automatically. You can leave this page and return later.'
              : 'Evaluation is running in the background. Retrieving annotations and source evidence…'}
          </span>
        </div>
      )}

      {!isRunning && analysis?.status === 'FAILED' && failure && (
        <ModuleStatusNotice status="FAILED" code={failure.code} message={failure.message} />
      )}

      {infoNotice && !isRunning && analysis?.status !== 'FAILED' && (
        <div className="info-notice" role="status">
          <span>{infoNotice}</span>
        </div>
      )}

      {!isRunning && analysis?.status === 'COMPLETED' && !report && (
        <div className="panel compact-panel">
          <button type="button" className="button button-outline button-small" onClick={loadSavedEvidence}>
            Load saved evidence
          </button>
          {savedRecords && (
            <p className="saved-summary">
              {savedRecords.length} context-matched records saved.{' '}
              {savedRecords[0]?.sourceUrl && <SourceLink href={savedRecords[0].sourceUrl}>First source</SourceLink>}
            </p>
          )}
        </div>
      )}

      {reportQuery.isLoading && (
        <div className="inline-loading">
          <LoaderCircle size={18} className="spin" /> Loading clinical evidence report…
        </div>
      )}

      {reportFailure && analysis?.status !== 'FAILED' && (
        <ModuleStatusNotice
          status="UNAVAILABLE"
          code={reportFailure.code}
          message={reportFailure.message}
        />
      )}

      <div className="case-next-step"><strong>Review evidence, then export your report</strong><span>PubMed summaries and confidence checks appear below. Saved results are included in the report.</span><a className="source-link" href={`/app/analyses/${analysisId}/report`}>Open research report →</a></div>
      <EvidenceBoard key={analysisId} result={report} />

      <PubMedResearch key={`pubmed-${analysisId}`} analysisId={analysisId} autoSearch={Boolean((location.state?.autoResearch || autoResearch) && analysis && !isRunning && analysis.status !== 'CANCELLED')} />

      <ScientificLimitationNote title="Scientific limitations">
        Evidence associations are retrieved from curated CIViC records and Ensembl annotations. They do not represent
        patient-response probabilities or clinical treatment recommendations.
      </ScientificLimitationNote>
    </div>
  );
}
