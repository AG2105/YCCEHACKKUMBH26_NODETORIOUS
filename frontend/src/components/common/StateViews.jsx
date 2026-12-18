import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Clock3,
  FolderSearch,
  Info,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { Badge, Button } from '../ui';

export function PageLoading({ message = 'Loading research data…' }) {
  return (
    <div className="panel state-panel" role="status">
      <LoaderCircle size={24} className="spin state-spinner" />
      <p>{message}</p>
    </div>
  );
}

export function SkeletonBlock({ rows = 3 }) {
  return (
    <div className="panel skeleton-panel" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row" />
      ))}
    </div>
  );
}

export function ApiErrorState({ error, title = 'Could not load research data', onRetry }) {
  const message = typeof error === 'string' ? error : error?.message || 'An unexpected server error occurred.';
  return (
    <div className="panel state-panel" role="alert">
      <div className="empty-icon state-icon-error">
        <AlertCircle size={24} />
      </div>
      <h2>{title}</h2>
      <p>{message}</p>
      {error?.requestId && <small className="request-id-note">Request ID: {error.requestId}</small>}
      {onRetry && (
        <div className="state-actions">
          <Button className="button-outline" onClick={onRetry}>
            <RefreshCw size={15} /> Retry request
          </Button>
        </div>
      )}
    </div>
  );
}

export function ResourceNotFound({
  title = 'Research resource not found',
  description = 'This case, profile, or analysis does not exist or belongs to another account.',
  backTo = '/app/cases',
  backLabel = 'Back to research cases',
}) {
  return (
    <div className="panel state-panel">
      <div className="empty-icon">
        <FolderSearch size={24} />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="state-actions">
        <Link to={backTo} className="button button-outline">
          {backLabel}
        </Link>
      </div>
    </div>
  );
}

export function AuthRequiredState({ to = '/login' }) {
  return (
    <div className="panel state-panel">
      <div className="empty-icon">
        <LockKeyhole size={24} />
      </div>
      <h2>Authentication required</h2>
      <p>Sign in to access your research cases, genomic profiles, and analytical runs.</p>
      <div className="state-actions">
        <Link to={to} className="button">
          Sign in
        </Link>
      </div>
    </div>
  );
}

export function MissingContextState({
  title = 'Workspace context required',
  description = 'Select a research case, genomic profile, or analysis run before opening this view.',
  actionTo = '/app/cases',
  actionLabel = 'Select a research case',
}) {
  return (
    <div className="panel state-panel">
      <div className="empty-icon">
        <FolderSearch size={24} />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="state-actions">
        <Link to={actionTo} className="button button-outline">
          {actionLabel}
        </Link>
      </div>
    </div>
  );
}

export function PendingFeatureState({
  title,
  phase = 'Upcoming milestone',
  backendAvailable = true,
  description,
  children,
}) {
  return (
    <div className="panel state-panel">
      <div className="empty-icon">
        <Wrench size={24} />
      </div>
      <div className="state-badges">
        <Badge tone={backendAvailable ? 'green' : 'amber'}>
          {backendAvailable ? 'Backend endpoint available' : 'Backend pending'}
        </Badge>
        <Badge tone="neutral">Frontend: {phase}</Badge>
      </div>
      <h2>{title}</h2>
      <p>
        {description ||
          'The frontend visualization for this module is scheduled for a subsequent milestone and is intentionally not fabricated here.'}
      </p>
      {children}
    </div>
  );
}

export function CapabilityUnavailableState({ title, state = 'unavailable', reason, phase }) {
  const labelMap = {
    disabled: 'Gated / Disabled',
    unregistered: 'Not registered on worker',
    unavailable: 'Unavailable on backend',
    unknown: 'Capability status unknown',
  };
  return (
    <div className="panel state-panel">
      <div className="empty-icon state-icon-warn">
        <Ban size={24} />
      </div>
      <div className="state-badges">
        <Badge tone="amber">{labelMap[state] || 'Unavailable'}</Badge>
        {phase && <Badge tone="neutral">{phase}</Badge>}
      </div>
      <h2>{title}</h2>
      <p>{reason || 'This scientific capability is not active in the current backend environment.'}</p>
    </div>
  );
}

export function ModuleStatusNotice({ status, message, code }) {
  const isRunning = status === 'QUEUED' || status === 'RUNNING' || status === 'PENDING';
  const isFailed = status === 'FAILED' || status === 'SKIPPED';
  return (
    <div className={`info-notice ${isFailed ? 'module-notice-warn' : ''}`} role={isFailed ? 'alert' : 'status'}>
      {isRunning ? <Clock3 size={16} /> : <Info size={16} />}
      <div>
        <strong>{code || status}</strong>
        {message && <span> — {message}</span>}
      </div>
    </div>
  );
}

export function ScientificLimitationNote({ title = 'Research use only', children }) {
  return (
    <div className="interpretation-note">
      <ShieldAlert size={17} />
      <p>
        <strong>{title}.</strong> {children}
      </p>
    </div>
  );
}
