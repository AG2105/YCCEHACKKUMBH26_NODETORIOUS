import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Info, Play } from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import {
  useAnalysisModulesQuery,
  useCapabilitiesQuery,
  useLaunchAnalysisMutation,
  useProfileReadinessQuery,
} from '../../lib/query/hooks';

const CONFIGURABLE_MODULES = [
  'annotations',
  'tumorResearch',
  'clonalEvolution',
  'resistanceForecast',
  'clinicalEvidence',
  'cohortComparison',
  'knowledgeGraph',
];

function makeIdempotencyKey() {
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function ProfileAnalyzePage() {
  const { profileId } = useParams();
  const { profile } = useOutletContext() || {};
  const navigate = useNavigate();

  const capQuery = useCapabilitiesQuery();
  const modulesQuery = useAnalysisModulesQuery();
  const readinessQuery = useProfileReadinessQuery(profileId);
  const launchMutation = useLaunchAnalysisMutation(profileId);

  const [selected, setSelected] = useState(['tumorResearch']);
  const [enableNetwork, setEnableNetwork] = useState(false);
  const [includeOptional, setIncludeOptional] = useState(false);
  const [drugIdsInput, setDrugIdsInput] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);

  useEffect(() => {
    document.title = 'Configure Analysis · Helix';
  }, []);

  const moduleList = useMemo(() => {
    const raw = modulesQuery.data || capQuery.data?.modules || [];
    return raw.filter(m => CONFIGURABLE_MODULES.includes(m.id));
  }, [modulesQuery.data, capQuery.data]);

  const readinessMap = readinessQuery.data || {};

  function isModuleSelectable(mod) {
    if (!mod.available) return false;
    const r = readinessMap[mod.id];
    if (r && r.status === 'BLOCKED') return false;
    return true;
  }

  function toggleModule(mod) {
    if (!isModuleSelectable(mod)) return;
    setIdempotencyKey(makeIdempotencyKey());
    setSelected(prev => (prev.includes(mod.id) ? prev.filter(id => id !== mod.id) : [...prev, mod.id]));
  }

  // Compute backend-resolved hard dependencies for preview
  const resolvedDeps = useMemo(() => {
    const byId = new Map(moduleList.map(m => [m.id, m]));
    const deps = new Set();
    function visit(id) {
      const m = byId.get(id);
      if (!m) return;
      for (const d of m.hardDependencies || []) {
        if (!selected.includes(d)) deps.add(d);
        visit(d);
      }
      if (includeOptional) {
        for (const d of m.optionalDependencies || []) {
          if (!selected.includes(d)) deps.add(d);
        }
      }
    }
    selected.forEach(visit);
    return [...deps];
  }, [moduleList, selected, includeOptional]);

  const needsDrugIds = selected.includes('resistanceForecast');
  const parsedDrugIds = drugIdsInput
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const drugIdsInvalid = needsDrugIds && parsedDrugIds.length === 0;

  async function handleLaunch() {
    if (selected.length === 0 || drugIdsInvalid || launchMutation.isPending) return;
    const parameters = {};
    if (selected.includes('tumorResearch')) parameters.tumorResearch = { network: enableNetwork };
    if (needsDrugIds) {
      parameters.resistanceForecast = { drugIds: parsedDrugIds };
    }
    const payload = {
      modules: selected,
      includeOptional,
      ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
      independentRerun: true,
    };

    try {
      const run = await launchMutation.mutateAsync({ payload, idempotencyKey });
      navigate(`/app/analyses/${run.analysisId}`);
    } catch {
      // Retain idempotencyKey so retries of the same logical submission reuse it.
    }
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">ANALYSIS ORCHESTRATION</div>
          <h1>Configure & launch analysis</h1>
          <p>
            Select available modules compatible with this profile ({profile?.mutationCount ?? '—'} mutations).
          </p>
        </div>
        <Link to={`/app/profiles/${profileId}/analyses`} className="button button-outline button-small">
          Analysis history
        </Link>
      </div>

      <ErrorNotice error={launchMutation.error} />
      {selected.includes('tumorResearch') && <label className="checkbox-row">
        <input type="checkbox" checked={enableNetwork} onChange={event => {
          setEnableNetwork(event.target.checked);
          setIdempotencyKey(makeIdempotencyKey());
        }} /> Include experimental STRING propagation
      </label>}


      {modulesQuery.isLoading || readinessQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : modulesQuery.isError ? (
        <ApiErrorState error={modulesQuery.error} onRetry={() => modulesQuery.refetch()} />
      ) : (
        <div className="module-grid">
          {moduleList.map(mod => {
            const r = readinessMap[mod.id];
            const selectable = isModuleSelectable(mod);
            const checked = selected.includes(mod.id);
            const missing = r?.missingPrerequisites || [];

            return (
              <div
                key={mod.id}
                className={`panel module-card ${checked ? 'module-card-selected' : ''} ${!selectable ? 'module-card-disabled' : ''}`}
              >
                <div className="module-card-top">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!selectable}
                      onChange={() => toggleModule(mod)}
                    />
                    <strong>{mod.id}</strong>
                  </label>
                  <Badge tone={mod.available ? 'green' : 'amber'}>
                    {mod.available ? mod.moduleVersion || 'active' : mod.id === 'signatures' ? 'Gated' : 'Unavailable'}
                  </Badge>
                </div>

                <p className="notes-text">{mod.description || 'Analytical module'}</p>

                <div className="module-meta">
                  <span>
                    Readiness:{' '}
                    <Badge tone={r?.status === 'READY' ? 'green' : r ? 'amber' : 'neutral'}>
                      {r?.status || 'Checked at run'}
                    </Badge>
                  </span>
                  {mod.hardDependencies?.length > 0 && (
                    <small>Hard deps: {mod.hardDependencies.join(', ')}</small>
                  )}
                  {mod.optionalDependencies?.length > 0 && (
                    <small>Optional deps: {mod.optionalDependencies.join(', ')}</small>
                  )}
                  {missing.length > 0 && (
                    <small className="field-error">Missing: {missing.join(', ')}</small>
                  )}
                </div>

                {mod.id === 'resistanceForecast' && checked && (
                  <div className="module-param-box">
                    <label>
                      Documented drug IDs (comma-separated, required)
                      <input
                        aria-label="Resistance drug IDs"
                        value={drugIdsInput}
                        onChange={e => {
                          setDrugIdsInput(e.target.value);
                          setIdempotencyKey(makeIdempotencyKey());
                        }}
                        placeholder="e.g. drug:vemurafenib, drug:trametinib"
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <section className="panel compact-panel">
        <div className="eyebrow">EXECUTION PLAN REVIEW</div>
        <div className="plan-summary">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={includeOptional}
              onChange={e => {
                setIncludeOptional(e.target.checked);
                setIdempotencyKey(makeIdempotencyKey());
              }}
            />
            Include optional upstream dependencies when resolving execution plan
          </label>

          <p className="notes-text">
            <strong>Selected modules:</strong> {selected.length ? selected.join(', ') : 'None'}
          </p>
          {resolvedDeps.length > 0 && (
            <p className="notes-text">
              <Info size={14} /> Backend will automatically include dependencies: {resolvedDeps.join(', ')}
            </p>
          )}
          <p className="notes-text">
            <Info size={14} /> Tumour evolution simulations run as separate child scenarios after an analysis with{' '}
            <code>clonalEvolution</code> completes.
          </p>
          <p className="notes-text">
            <small>Idempotency key: <code>{idempotencyKey}</code></small>
          </p>
        </div>

        {drugIdsInvalid && (
          <div className="info-notice module-notice-warn" role="alert">
            <AlertTriangle size={15} />
            <span>Enter at least one drug ID for resistanceForecast.</span>
          </div>
        )}

        <div className="wizard-actions">
          <Button
            loading={launchMutation.isPending}
            disabled={selected.length === 0 || drugIdsInvalid || launchMutation.isPending}
            onClick={handleLaunch}
          >
            <Play size={16} /> Launch analysis <ArrowRight size={16} />
          </Button>
        </div>
      </section>

      <ScientificLimitationNote title="Research execution">
        Module execution requires the background worker. Unregistered or gated modules (such as signatures without a
        reference FASTA) cannot be launched.
      </ScientificLimitationNote>
    </div>
  );
}
