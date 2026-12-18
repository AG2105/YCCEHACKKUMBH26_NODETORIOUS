import { AlertTriangle, ArrowDownToLine, Info } from 'lucide-react';
import { Badge, SourceLink } from '../ui';
import {
  ApiErrorState,
  CapabilityUnavailableState,
  ModuleStatusNotice,
  PageLoading,
  ScientificLimitationNote,
} from '../common/StateViews';
import { downloadJson } from '../../lib/api';
import { useOutletContext } from 'react-router-dom';
import { useProfileReadinessQuery } from '../../lib/query/hooks';
import { Button } from '../ui';

function ModulePrerequisites({ state, title }) {
  const context = useOutletContext() || {};
  const readiness = useProfileReadinessQuery(context.analysis?.profileId || context.profile?.profileId);
  const required = readiness.data?.[state.moduleId]?.missingPrerequisites || [];
  return <section className="panel state-panel" role="status">
    <div className="empty-icon"><Info size={24} /></div>
    <h2>{title || 'This visualiser'} needs additional inputs</h2>
    <p>{state.reason}</p>
    {required.length > 0 && <ul className="visualiser-requirements">{required.map(item => <li key={item}>{item}</li>)}</ul>}
    {context.openVisualiserPanel && <div className="state-actions">
      <Button onClick={() => context.openVisualiserPanel('configure')}>Configure this visualiser</Button>
      <Button className="button-outline" onClick={() => context.openVisualiserPanel('quality')}>Review profile data</Button>
    </div>}
  </section>;
}

export function ResultStateGate({ state, title, children }) {
  if (state.kind === 'prerequisites') return <ModulePrerequisites state={state} title={title} />;
  if (state.kind === 'loading') {
    return <PageLoading message={state.reason} />;
  }
  if (['disabled', 'unregistered', 'unavailable'].includes(state.kind)) {
    return <CapabilityUnavailableState title={title} state={state.kind} reason={state.reason} />;
  }
  if (state.kind === 'invalid_contract') {
    return <ApiErrorState error={state.error} title={`${title}: invalid result contract`} />;
  }
  if (['not_requested', 'queued', 'running', 'failed', 'cancelled'].includes(state.kind)) {
    const statusMap = {
      not_requested: 'NOT_REQUESTED',
      queued: 'QUEUED',
      running: 'RUNNING',
      failed: 'FAILED',
      cancelled: 'CANCELLED',
    };
    return <ModuleStatusNotice status={statusMap[state.kind]} code={title} message={state.reason} />;
  }
  return children;
}

export function ResultHeader({ eyebrow, title, subtitle, envelope, exportName, badgeText }) {
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>
          {subtitle}{' '}
          {badgeText && <Badge tone="green">{badgeText}</Badge>}{' '}
          {envelope?.reusedFrom && <Badge tone="neutral">Reused from {envelope.reusedFrom}</Badge>}
        </p>
      </div>
      {envelope && (
        <button
          type="button"
          className="button button-outline button-small"
          onClick={() => downloadJson(envelope, exportName || 'helix-module-result.json')}
        >
          <ArrowDownToLine size={15} /> Export JSON
        </button>
      )}
    </div>
  );
}

export function UncertaintyNotice({ uncertainty, label = 'Uncertainty' }) {
  if (uncertainty === null || uncertainty === undefined) {
    return (
      <div className="info-notice" role="status">
        <Info size={15} />
        <span>
          <strong>{label}:</strong> Not available (null). No confidence interval was emitted by the model.
        </span>
      </div>
    );
  }
  return (
    <div className="info-notice" role="status">
      <Info size={15} />
      <span>
        <strong>{label}:</strong> {typeof uncertainty === 'string' ? uncertainty : JSON.stringify(uncertainty)}
      </span>
    </div>
  );
}

export function ProvenancePanel({ provenance, warnings = [] }) {
  const sources = provenance?.sources || [];
  const notes = provenance?.notes || [];
  return (
    <section className="panel compact-panel">
      <div className="eyebrow">PROVENANCE & WARNINGS</div>
      {warnings.length > 0 && (
        <div className="warning-stack">
          {warnings.map((w, i) => (
            <div key={i} className="info-notice module-notice-warn">
              <AlertTriangle size={15} />
              <span>
                <strong>{w.code || 'WARNING'}:</strong> {w.message}
              </span>
            </div>
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="capability-pills">
          {sources.map((s, i) => (
            <span key={i} className="badge badge-neutral">
              {s.database || 'Source'} {s.datasetVersion ? `(${s.datasetVersion})` : ''}{' '}
              {s.url && <SourceLink href={s.url}>ref</SourceLink>}
            </span>
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <ul className="diagnostic-list">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <ScientificLimitationNote title="Research use only">
        Outputs are uncalibrated research computations and must not be used as clinical treatment recommendations.
      </ScientificLimitationNote>
    </section>
  );
}
