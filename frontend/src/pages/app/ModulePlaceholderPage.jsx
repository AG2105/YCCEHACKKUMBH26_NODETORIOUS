import { useEffect } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import {
  CapabilityUnavailableState,
  ModuleStatusNotice,
  PendingFeatureState,
  ScientificLimitationNote,
} from '../../components/common/StateViews';
import { useCapabilitiesQuery } from '../../lib/query/hooks';
import { MODULE_ROUTE_META, resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';

export default function ModulePlaceholderPage({
  scope = 'analysis',
  routeKey,
  title,
  phase = 'FE-03',
  backendAvailable = true,
  description,
}) {
  const params = useParams();
  const outletCtx = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();

  const meta = MODULE_ROUTE_META[routeKey];
  const displayTitle = title || meta?.label || 'Module';
  const displayPhase = meta?.phase || phase;

  useEffect(() => {
    document.title = `${displayTitle} · Helix`;
  }, [displayTitle]);

  const cap =
    scope === 'analysis'
      ? resolveModuleCapability(routeKey, {
          capabilities: capQuery.data,
          isError: capQuery.isError,
          isLoading: capQuery.isLoading,
        })
      : { state: backendAvailable ? 'available' : 'unavailable', reason: description };

  const slots = outletCtx.analysis?.slots || outletCtx.analysis?.modules || [];
  const slot = meta?.moduleId ? slots.find(s => s.moduleId === meta.moduleId) : null;

  const isCapBlocked = ['disabled', 'unregistered', 'unavailable', 'unknown'].includes(cap.state);

  return (
    <div className="page-stack">
      {slot && (
        <ModuleStatusNotice
          status={slot.status}
          code={`Run slot: ${slot.moduleId} (${slot.status})`}
          message={slot.skipReason || (slot.status === 'COMPLETED' ? 'Artifact stored on backend.' : '')}
        />
      )}

      {isCapBlocked ? (
        <CapabilityUnavailableState
          title={displayTitle}
          state={cap.state}
          reason={cap.reason}
          phase={displayPhase}
        />
      ) : (
        <PendingFeatureState
          title={displayTitle}
          phase={displayPhase}
          backendAvailable={backendAvailable}
          description={description}
        >
          {scope === 'profile' && params.profileId && (
            <div className="state-actions">
              <Link to={`/app/profiles/${params.profileId}/analyses`} className="button button-outline">
                <ArrowLeft size={15} /> Back to profile analyses
              </Link>
            </div>
          )}
          {scope === 'analysis' && params.analysisId && (
            <div className="state-actions">
              <Link to={`/app/analyses/${params.analysisId}/evidence`} className="button button-outline">
                <ArrowLeft size={15} /> Open clinical evidence
              </Link>
            </div>
          )}
        </PendingFeatureState>
      )}

      <ScientificLimitationNote title="Research integrity">
        Helix never fabricates analytical outputs or renders missing results as zero. Unavailable or unimplemented modules
        remain explicitly gated by backend capability discovery.
      </ScientificLimitationNote>
    </div>
  );
}
