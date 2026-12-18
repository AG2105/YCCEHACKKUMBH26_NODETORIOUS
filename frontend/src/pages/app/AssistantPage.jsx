import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bot } from 'lucide-react';
import CaseAssistantPanel from '../../features/assistant/CaseAssistantPanel';
import { useViewMode } from '../../features/viewMode/useViewMode';

export default function AssistantPage() {
  const [searchParams] = useSearchParams();
  const { isPatientMode } = useViewMode();

  const caseId = searchParams.get('caseId');
  const analysisId = searchParams.get('analysisId');

  useEffect(() => {
    document.title = 'Case RAG Assistant · Helix';
  }, []);

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">
            <Bot size={13} /> CASE-CONTEXT-AWARE RAG ASSISTANT
          </div>
          <h1>{isPatientMode ? 'Ask about your sample' : 'Case Intelligence Assistant'}</h1>
          <p>
            Select any research case to query its mutations, pathway propagation, clonal structure, and clinical
            evidence with grounded citations.
          </p>
        </div>
      </div>

      <CaseAssistantPanel preferredCaseId={caseId} preferredAnalysisId={analysisId} />
    </div>
  );
}
