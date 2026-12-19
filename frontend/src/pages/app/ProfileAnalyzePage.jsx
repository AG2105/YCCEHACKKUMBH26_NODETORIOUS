import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Info, Play, RefreshCw } from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import {
  useAnalysisModulesQuery,
  useCapabilitiesQuery,
  useLaunchAnalysisMutation,
  useProfileReadinessQuery,
} from '../../lib/query/hooks';
import { api } from '../../lib/api';
import { buildAutoAnalysisPayload, DEFAULT_DRUG_IDS } from '../../features/ingestion/ingestionUtils';

import ClonalMeasurements from '../../components/navigation/ClonalMeasurements';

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

export default function ProfileAnalyzePage({ embedded = false, profileOverride, initialModules, onLaunched } = {}) {
  const { profileId: routeProfileId } = useParams();
  const [searchParams] = useSearchParams();
  const context = useOutletContext() || {};
  const profile = profileOverride || context.profile;
  const profileId = profile?.profileId || routeProfileId;
  const navigate = useNavigate();

  const capQuery = useCapabilitiesQuery();
  const modulesQuery = useAnalysisModulesQuery();
  const launchMutation = useLaunchAnalysisMutation(profileId);

  const [selected, setSelected] = useState(() => initialModules || (searchParams.get('modules') === 'clonalEvolution' ? ['clonalEvolution'] : ['clinicalEvidence']));
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetError, setPresetError] = useState(null);
  const [advanced, setAdvanced] = useState(embedded || Boolean(initialModules?.length) || searchParams.has('modules'));
  const [enableNetwork, setEnableNetwork] = useState(false);
  const [mutationMultiplicity, setMutationMultiplicity] = useState('');
  const [includeOptional, setIncludeOptional] = useState(false);
  const [drugIdsInput, setDrugIdsInput] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [purity, setPurity] = useState('');
  const [mutationInputs, setMutationInputs] = useState({});
  const [selectingAll, setSelectingAll] = useState(false);

  useEffect(() => {
    if (!embedded) document.title = 'Configure Analysis · Helix';
  }, [embedded]);

  const moduleList = useMemo(() => {
    const raw = modulesQuery.data || capQuery.data?.modules || [];
    return raw.filter(m => CONFIGURABLE_MODULES.includes(m.id));
  }, [modulesQuery.data, capQuery.data]);

  function isModuleSelectable(mod) {
    if (!mod.available) return false;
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

  const plannedModules = useMemo(() => [...new Set([...selected, ...resolvedDeps])], [selected, resolvedDeps]);
  const needsClonalInputs = plannedModules.includes('clonalEvolution');
  const runParameters = useMemo(() => {
    const parameters = {};
    const clonal = {};
    if (mutationMultiplicity !== '' && Number.isFinite(Number(mutationMultiplicity))) clonal.mutationMultiplicity = Number(mutationMultiplicity);
    if (purity !== '' && Number.isFinite(Number(purity))) clonal.tumourPurity = Number(purity);
    const measurements = {}, multiplicities = {};
    for (const [id, fields] of Object.entries(mutationInputs)) {
      const { mutationMultiplicity: perMutation, ...observed } = fields;
      if (perMutation !== undefined) multiplicities[id] = Number(perMutation);
      if (Object.keys(observed).length) measurements[id] = Object.fromEntries(Object.entries(observed).map(([key, value]) => [key, Number(value)]));
    }
    if (Object.keys(measurements).length) clonal.mutationInputs = measurements;
    if (Object.keys(multiplicities).length) clonal.mutationMultiplicities = multiplicities;
    if (Object.keys(clonal).length && plannedModules.includes('clonalEvolution')) parameters.clonalEvolution = clonal;
    const drugIds = drugIdsInput.split(',').map(s => s.trim()).filter(Boolean);
    if (drugIds.length && plannedModules.includes('resistanceForecast')) parameters.resistanceForecast = { drugIds };
    return parameters;
  }, [mutationMultiplicity, purity, mutationInputs, drugIdsInput, plannedModules]);
  const [checkedParameters, setCheckedParameters] = useState({});
  useEffect(() => {
    const timer = setTimeout(() => setCheckedParameters(runParameters), 350);
    return () => clearTimeout(timer);
  }, [runParameters]);
  const readinessQuery = useProfileReadinessQuery(profileId, checkedParameters);

  const readinessMap = readinessQuery.data || {};
  const multiplicityInvalid = needsClonalInputs && mutationMultiplicity !== '' && (!Number.isFinite(Number(mutationMultiplicity)) || Number(mutationMultiplicity) <= 0);
  const numericInputsInvalid = needsClonalInputs && ((purity !== '' && !(Number(purity) > 0 && Number(purity) <= 1)) || Object.values(mutationInputs).some(fields => Object.entries(fields).some(([key, value]) => !Number.isFinite(Number(value)) || (key === 'vaf' ? Number(value) < 0 || Number(value) > 1 : Number(value) <= 0))));
  const selectedBlocked = modulesQuery.isLoading || readinessQuery.isLoading || readinessQuery.isError || readinessQuery.isFetching || JSON.stringify(checkedParameters) !== JSON.stringify(runParameters) || plannedModules.some(id => !moduleList.some(mod => mod.id === id && isModuleSelectable(mod)) || (id !== 'clinicalEvidence' && readinessMap[id]?.status === 'BLOCKED')) || numericInputsInvalid || (needsClonalInputs && readinessMap.clonalEvolution?.status === 'CONFIGURATION_REQUIRED' && mutationMultiplicity === '');
  const needsDrugIds = plannedModules.includes('resistanceForecast');
  const parsedDrugIds = drugIdsInput
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const drugIdsInvalid = needsDrugIds && parsedDrugIds.length === 0;

  async function applyAutoDefaults() {
    setSelectingAll(true);
    try {
      const [mutRes, segRes] = await Promise.all([
        api(`/profiles/${profileId}/mutations?page=1&limit=100`),
        api(`/profiles/${profileId}/copy-number-segments?page=1&limit=100`).catch(() => ({ items: [] })),
      ]);
      const mutations = Array.isArray(mutRes?.items) ? [...mutRes.items] : [];
      const totalMuts = mutRes?.pagination?.total ?? mutations.length;
      for (let page = 2; mutations.length < totalMuts && page <= 10; page += 1) {
        const next = await api(`/profiles/${profileId}/mutations?page=${page}&limit=100`);
        if (!next?.items?.length) break;
        mutations.push(...next.items);
      }
      const segments = Array.isArray(segRes?.items) ? [...segRes.items] : [];
      const totalSegs = segRes?.pagination?.total ?? segments.length;
      for (let page = 2; segments.length < totalSegs && page <= 10; page += 1) {
        const next = await api(`/profiles/${profileId}/copy-number-segments?page=${page}&limit=100`).catch(() => ({ items: [] }));
        if (!next?.items?.length) break;
        segments.push(...next.items);
      }
      const effectivePurity = purity !== '' && Number.isFinite(Number(purity))
        ? Number(purity)
        : profile?.sampleMetadata?.[0]?.tumourPurity ?? null;
      const sampleMeta = (profile?.sampleMetadata || []).map((s, idx) =>
        idx === 0 && effectivePurity !== null ? { ...s, tumourPurity: effectivePurity } : s,
      );
      const auto = buildAutoAnalysisPayload({
        ...profile,
        sampleMetadata: sampleMeta,
        mutations,
        copyNumberSegments: segments,
      });
      if (auto.parameters.clonalEvolution?.mutationMultiplicity !== undefined && mutationMultiplicity === '') {
        setMutationMultiplicity(String(auto.parameters.clonalEvolution.mutationMultiplicity));
      }
      if (auto.parameters.clonalEvolution?.mutationInputs) {
        setMutationInputs(prev => {
          const next = { ...prev };
          for (const [id, fields] of Object.entries(auto.parameters.clonalEvolution.mutationInputs)) {
            if (next[id]?.totalCopyNumber === undefined && fields.totalCopyNumber !== undefined) {
              next[id] = { ...next[id], totalCopyNumber: String(fields.totalCopyNumber) };
            }
          }
          return next;
        });
      }
    } catch {
      // Keep current selections even if mutation prefetch fails; user can still fill missing inputs manually.
    } finally {
      setIdempotencyKey(makeIdempotencyKey());
      setSelectingAll(false);
    }
  }

  async function handleSelectAll() {
    const selectableIds = moduleList.filter(isModuleSelectable).map(m => m.id);
    if (!selectableIds.length) return;
    setSelected(selectableIds);
    setEnableNetwork(true);
    if (!drugIdsInput.trim()) setDrugIdsInput(DEFAULT_DRUG_IDS.join(', '));
    await applyAutoDefaults();
  }

  async function handleLaunch() {
    if (selected.length === 0 || (advanced && selectedBlocked) || multiplicityInvalid || drugIdsInvalid || launchMutation.isPending || presetBusy) return;
    const parameters = Object.fromEntries(Object.entries(runParameters).filter(([id]) => plannedModules.includes(id)));
    if (selected.includes('tumorResearch')) parameters.tumorResearch = { network: enableNetwork };
    const payload = {
      modules: selected,
      includeOptional,
      ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
      independentRerun: true,
    };

    try {
      if (!advanced && !embedded) { setPresetBusy(true); setPresetError(null); const run = await api(`/profiles/${profileId}/analyze`, { method: 'POST', body: {} }); navigate(`/app/analyses/${run.analysisId}`); return; }
      const run = await launchMutation.mutateAsync({ payload, idempotencyKey });
      if (onLaunched) { onLaunched(run); return; }
      navigate(`/app/analyses/${run.analysisId}${searchParams.get('returnTo') === 'visualisers' && selected.includes('clonalEvolution') ? '/simulator' : ''}`);
    } catch (error) { setPresetError(error); } finally { setPresetBusy(false); }
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">ANALYSIS ORCHESTRATION</div>
          {embedded ? <h2>Configure this visualiser</h2> : <h1>Configure & launch analysis</h1>}
          <p>
            Analyze this profile ({profile?.mutationCount ?? '—'} mutations). Add specialist analyses only when you need them.
          </p>
        </div>
        {!embedded ? (
          <Button className="button-small" onClick={handleSelectAll} loading={selectingAll} disabled={modulesQuery.isLoading || !moduleList.some(isModuleSelectable) || selectingAll}>
            Select all
          </Button>
        ) : needsClonalInputs && (
          <Button className="button-small" onClick={applyAutoDefaults} loading={selectingAll} disabled={selectingAll}>
            Apply defaults
          </Button>
        )}
        <Button className="button-outline button-small" onClick={() => { modulesQuery.refetch(); readinessQuery.refetch(); }} disabled={readinessQuery.isFetching}><RefreshCw size={14} /> Refresh readiness</Button>
        {!embedded && <Link to={`/app/profiles/${profileId}/analyses`} className="button button-outline button-small">
          Analysis history
        </Link>}
      </div>

      <ErrorNotice error={presetError || launchMutation.error || readinessQuery.error} />
      <section className="panel compact-panel"><h2>Recommended analysis</h2><p>The server selects eligible signatures, pathway, clone, cohort and evidence stages from this profile. Missing measurements or services are explained in the results; they do not block unrelated stages.</p></section>
      <details className="panel compact-panel" open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)}><summary>Advanced analysis settings</summary>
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
          {moduleList.filter(mod => !embedded || !initialModules?.length || initialModules.includes(mod.id) || resolvedDeps.includes(mod.id)).map(mod => {
            const r = readinessMap[mod.id];
            const selectable = isModuleSelectable(mod);
            const checked = plannedModules.includes(mod.id);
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
                    <Badge tone={['READY', 'INPUT_READY'].includes(r?.status) ? 'green' : r ? 'amber' : 'neutral'}>
                      {r?.status === 'INPUT_READY' ? 'Inputs ready' : r?.status === 'CONFIGURATION_REQUIRED' ? 'Configure below' : r?.status || 'Checked at run'}
                    </Badge>
                  </span>
                  {mod.hardDependencies?.length > 0 && (
                    <small>Hard deps: {mod.hardDependencies.join(', ')}</small>
                  )}
                  {mod.optionalDependencies?.length > 0 && (
                    <small>Optional deps: {mod.optionalDependencies.join(', ')}</small>
                  )}
                  {missing.length > 0 && (
                    <small className="field-error">Required: {missing.join(', ')}</small>
                  )}
                </div>

                {mod.id === 'tumorResearch' && checked && (
                  <div className="module-param-box">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={enableNetwork}
                        onChange={event => {
                          setEnableNetwork(event.target.checked);
                          setIdempotencyKey(makeIdempotencyKey());
                        }}
                      />
                      Include experimental STRING propagation
                    </label>
                    <p className="muted-note">Runs optional network propagation on the pinned STRING 12.0 204-gene panel subgraph.</p>
                  </div>
                )}
                {mod.id === 'clonalEvolution' && checked && <div className="module-param-box"><label>Common mutation multiplicity (optional)<input type="number" min="1" step="1" aria-label="Common mutation multiplicity" value={mutationMultiplicity} onChange={event => { setMutationMultiplicity(event.target.value); setIdempotencyKey(makeIdempotencyKey()); }} placeholder="Use per-mutation values from the profile" /></label><p className="muted-note">Only supply a common value when it is justified for every mutation. Otherwise, use the per-mutation multiplicities imported with the profile.</p>{multiplicityInvalid && <p className="field-error">Multiplicity must be a positive number.</p>}</div>}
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

      {needsClonalInputs && <ClonalMeasurements profile={profile} purity={purity} values={mutationInputs} onPurity={value => { setPurity(value); setIdempotencyKey(makeIdempotencyKey()); }} onValues={value => { setMutationInputs(value); setIdempotencyKey(makeIdempotencyKey()); }} />}

      </details>
      <details className="panel compact-panel"><summary>Execution details</summary>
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
            {!embedded && <small>Idempotency key: <code>{idempotencyKey}</code></small>}
          </p>
        </div>

        {drugIdsInvalid && (
          <div className="info-notice module-notice-warn" role="alert">
            <AlertTriangle size={15} />
            <span>Enter at least one drug ID for resistanceForecast.</span>
          </div>
        )}

      </details>
      {selectedBlocked && <p className="info-notice" role="status">{plannedModules.flatMap(id => readinessMap[id]?.missingPrerequisites || []).join('; ') || 'Checking analysis availability and input requirements…'} Open Advanced analysis settings for specialist inputs.</p>}
        <div className="wizard-actions">
          <Button
            loading={launchMutation.isPending || presetBusy}
            disabled={selected.length === 0 || (advanced && selectedBlocked) || multiplicityInvalid || drugIdsInvalid || launchMutation.isPending || presetBusy}
            onClick={handleLaunch}
          >
            <Play size={16} /> Launch analysis <ArrowRight size={16} />
          </Button>
        </div>

      <ScientificLimitationNote title="Research execution">
        Analysis runs automatically in the background. Select any available module to configure it here. Launch becomes available after the live input, reference, and service checks pass.
      </ScientificLimitationNote>
    </div>
  );
}
