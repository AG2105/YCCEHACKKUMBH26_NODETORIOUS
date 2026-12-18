import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Database,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Empty, ErrorNotice } from '../../components/ui';
import { ApiErrorState, SkeletonBlock } from '../../components/common/StateViews';
import { useViewMode } from '../viewMode/useViewMode';
import {
  useAssistantChatMutation,
  useAssistantContextQuery,
  useAssistantHistoryQuery,
  useCasesQuery,
  useClearAssistantHistoryMutation,
} from '../../lib/query/hooks';

function renderFormattedText(text) {
  const lines = String(text || '').split('\n');
  return lines.map((line, i) => {
    const tokens = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={i} style={{ margin: '0 0 6px', lineHeight: 1.55 }}>
        {tokens.map((tok, j) =>
          tok.startsWith('**') && tok.endsWith('**') ? (
            <strong key={j}>{tok.slice(2, -2)}</strong>
          ) : (
            <span key={j}>{tok}</span>
          ),
        )}
      </p>
    );
  });
}

function CitationList({ citations }) {
  const [open, setOpen] = useState(false);
  if (!citations?.length) return null;

  return (
    <div style={{ marginTop: 10, borderTop: '1px solid #e2e7da', paddingTop: 8 }}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 11,
          fontWeight: 600,
          color: '#298ff0',
          background: 'transparent',
          border: 'none',
          padding: 0,
        }}
      >
        <Database size={13} />
        {citations.length} retrieved context chunk{citations.length > 1 ? 's' : ''}
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          {citations.map(c => (
            <div
              key={`${c.chunkId}-${c.index}`}
              style={{
                background: '#f5f8fc',
                border: '1px solid #e0e8f2',
                borderRadius: 6,
                padding: '8px 10px',
                fontSize: 11,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                <strong style={{ color: '#183c61' }}>
                  [{c.index}] {c.title}
                </strong>
                <span style={{ color: '#7a8ea5', whiteSpace: 'nowrap' }}>
                  {c.category}
                  {typeof c.score === 'number' ? ` · score ${c.score.toFixed(2)}` : ''}
                </span>
              </div>
              <div style={{ color: '#526c89', lineHeight: 1.5 }}>{c.snippet}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CaseAssistantPanel({
  preferredCaseId = null,
  preferredAnalysisId = null,
  compact = false,
}) {
  const { isPatientMode } = useViewMode();
  const casesQuery = useCasesQuery({ page: 1, limit: 50, status: 'ACTIVE', sort: '-createdAt' });
  const cases = casesQuery.data?.items || [];

  const [manualCaseId, setManualCaseId] = useState(null);
  const selectedCaseId =
    manualCaseId && cases.some(c => c.caseId === manualCaseId)
      ? manualCaseId
      : preferredCaseId && cases.some(c => c.caseId === preferredCaseId)
        ? preferredCaseId
        : cases[0]?.caseId || null;

  const activeAnalysisForCase =
    selectedCaseId === preferredCaseId ? preferredAnalysisId : null;

  const contextQuery = useAssistantContextQuery(selectedCaseId, activeAnalysisForCase);
  const historyQuery = useAssistantHistoryQuery(selectedCaseId);
  const chatMutation = useAssistantChatMutation(selectedCaseId);
  const clearMutation = useClearAssistantHistoryMutation(selectedCaseId);

  const [draft, setDraft] = useState('');
  const scrollRef = useRef(null);

  const messages = historyQuery.data?.messages || [];
  const summary = contextQuery.data?.summary || null;
  const prompts = contextQuery.data?.suggestedPrompts || [];

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, chatMutation.isPending]);

  async function sendQuestion(text) {
    const clean = String(text ?? draft).trim();
    if (!clean || !selectedCaseId || chatMutation.isPending) return;
    if (!text) setDraft('');
    try {
      await chatMutation.mutateAsync({
        message: clean,
        analysisId: activeAnalysisForCase,
      });
    } catch {
      // Handled by chatMutation.error
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    sendQuestion();
  }

  if (casesQuery.isLoading) {
    return <SkeletonBlock rows={4} />;
  }

  if (casesQuery.isError) {
    return (
      <ApiErrorState
        error={casesQuery.error}
        title="Could not load research cases"
        onRetry={() => casesQuery.refetch()}
      />
    );
  }

  if (!cases.length) {
    return (
      <Empty icon={Bot} title="No cases indexed yet">
        Create a research case and upload a VCF or MAF profile to chat with the case-aware RAG assistant.
      </Empty>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%' }}>
      <div
        className="panel compact-panel"
        style={{ padding: compact ? '12px 14px' : '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ flex: 1, minWidth: 200 }}>
            Selected case context
            <select
              aria-label="Select case for RAG assistant"
              value={selectedCaseId || ''}
              onChange={e => setManualCaseId(e.target.value)}
            >
              {cases.map(c => (
                <option key={c.caseId} value={c.caseId}>
                  {c.displayLabel}
                  {c.cancerType ? ` · ${c.cancerType}` : ''}
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 14 }}>
            <Badge tone={isPatientMode ? 'amber' : 'green'}>
              {isPatientMode ? 'Patient Guide RAG' : 'Doctor / Research RAG'}
            </Badge>
            {messages.length > 0 && (
              <Button
                type="button"
                className="button-outline button-small"
                loading={clearMutation.isPending}
                onClick={() => clearMutation.mutate()}
              >
                <Trash2 size={13} /> Clear
              </Button>
            )}
          </div>
        </div>

        {contextQuery.isLoading ? (
          <div style={{ fontSize: 11, color: '#7a8ea5' }}>Indexing case context chunks…</div>
        ) : summary ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
            <Badge tone="green">{summary.totalIndexedChunks} indexed chunks</Badge>
            <Badge tone="green">{summary.mutationCount} mutations</Badge>
            {summary.genomeBuild && <Badge tone="green">{summary.genomeBuild}</Badge>}
            <Badge tone={summary.completedModules.length ? 'green' : 'amber'}>
              {summary.completedModules.length} completed modules
            </Badge>
          </div>
        ) : null}
      </div>

      {contextQuery.isError && <ErrorNotice error={contextQuery.error} />}
      {chatMutation.isError && <ErrorNotice error={chatMutation.error} />}

      <div
        ref={scrollRef}
        className="panel"
        style={{
          flex: 1,
          minHeight: compact ? 280 : 380,
          maxHeight: compact ? '52vh' : '58vh',
          overflowY: 'auto',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {historyQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : messages.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: 'auto 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#183c61', fontWeight: 600 }}>
              <Sparkles size={16} color="#298ff0" />
              <span>
                Ask anything about <strong>{summary?.displayLabel || 'this case'}</strong>
              </span>
            </div>
            <p style={{ fontSize: 12, color: '#7a8ea5', lineHeight: 1.6 }}>
              Every answer retrieves grounded chunks from this case&apos;s uploaded mutations, quality checks,
              completed analysis modules, and clinical evidence — and adapts automatically to your account role.
            </p>
            {prompts.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {prompts.map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    className="button button-outline button-small"
                    style={{ textAlign: 'left', height: 'auto', lineHeight: 1.4, justifyContent: 'flex-start' }}
                    onClick={() => sendQuestion(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map(msg => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.messageId}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'stretch',
                  maxWidth: isUser ? '84%' : '100%',
                  background: isUser ? '#298ff0' : '#f9fbfe',
                  color: isUser ? '#ffffff' : '#21334b',
                  border: isUser ? '1px solid #298ff0' : '1px solid #e0e8f2',
                  borderRadius: 10,
                  padding: '11px 14px',
                  fontSize: 13,
                }}
              >
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: 0.7,
                    opacity: 0.75,
                    marginBottom: 5,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span>{isUser ? 'YOU' : 'HELIX CASE RAG'}</span>
                  {!isUser && msg.responderMode && <span>{msg.responderMode}</span>}
                </div>
                {renderFormattedText(msg.content)}
                {!isUser && <CitationList citations={msg.citations} />}
              </div>
            );
          })
        )}

        {chatMutation.isPending && (
          <div style={{ fontSize: 12, color: '#7a8ea5' }}>
            Retrieving relevant case chunks and synthesizing grounded response…
          </div>
        )}
      </div>

      {messages.length > 0 && prompts.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {prompts.slice(0, 3).map(prompt => (
            <button
              key={prompt}
              type="button"
              className="button button-outline button-small"
              style={{ fontSize: 11, padding: '6px 10px' }}
              disabled={chatMutation.isPending}
              onClick={() => sendQuestion(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          aria-label="Ask a question about the selected case"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder={
            isPatientMode
              ? 'Ask in plain language about this sample or questions for your doctor…'
              : 'Ask about mutations, VAF, pathways, signatures, clones, or therapies…'
          }
          maxLength={2000}
          disabled={!selectedCaseId || chatMutation.isPending}
          style={{ flex: 1 }}
        />
        <Button type="submit" loading={chatMutation.isPending} disabled={!draft.trim() || !selectedCaseId}>
          <Send size={15} /> Ask
        </Button>
      </form>
    </div>
  );
}
