import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, RefreshCw, Settings2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useCaseQuery, useProfileQuery, useUserScope } from '../../lib/query/hooks';
import { CasesListSchema, ProfilesListSchema, AnalysesListSchema } from '../../contracts/api';
import { Button, ErrorNotice } from '../ui';
import { SkeletonBlock } from '../common/StateViews';
import { currentVisualiser, visualiserUrl, visualiserViews } from './visualiserRoutes';
import './VisualiserControls.css';

const Configure = lazy(() => import('../../pages/app/ProfileAnalyzePage'));
const Quality = lazy(() => import('../../pages/app/ProfileQualityPage'));
const Mutations = lazy(() => import('../../pages/app/ProfileMutationsPage'));
const ImportProfile = lazy(() => import('../../features/ingestion/IngestionWizard'));

function useOptions(path, schema) {
  const scope = useUserScope();
  return useInfiniteQuery({
    queryKey: ['visualiser-choices', scope, path], initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => api(`${path}?page=${pageParam}&limit=100`, { signal, schema }),
    enabled: Boolean(path), staleTime: 30_000, retry: false,
    getNextPageParam: (last, pages) => pages.reduce((count, page) => count + page.items.length, 0) < last.pagination.total ? pages.length + 1 : undefined,
  });
}
function Choice({ label, query, value, items, onChange, placeholder }) {
  return <div className="visualiser-choice"><label>{label}<select aria-label={`Visualiser ${label.toLowerCase()}`} value={value || ''} onChange={event => onChange(event.target.value)}>
    <option value="">{query.isLoading ? 'Loading…' : placeholder}</option>{items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
  </select></label>{query.isError && <div className="visualiser-choice-note">Could not load choices. <button type="button" onClick={() => query.refetch()}>Retry</button></div>}
  {query.hasNextPage && <button type="button" disabled={query.isFetchingNextPage} className="visualiser-more" onClick={() => query.fetchNextPage()}>Load more {label.toLowerCase()} choices</button>}</div>;
}
const rows = query => query.data?.pages.flatMap(page => page.items) || [];
const withCurrent = (items, id, label) => id && !items.some(item => item.id === id) ? [{ id, label }, ...items] : items;
const profileLabel = profile => `${profile.sampleMetadata?.[0]?.sampleId || profile.profileId?.slice(-8) || 'Profile'} · ${profile.mutationCount ?? '—'} mutations`;

export default function VisualiserControls({ analysis, profile: suppliedProfile, panel, onPanelChange, controlRef }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useUserScope();
  const { pathname } = useLocation();
  const view = currentVisualiser(pathname);
  const profileId = suppliedProfile?.profileId || analysis?.profileId;
  const profileQuery = useProfileQuery(profileId);
  const profile = suppliedProfile || profileQuery.data;
  const caseId = profile?.caseId || analysis?.caseId;
  const [browseCaseId, setBrowseCaseId] = useState(caseId || '');
  const dirty = useRef(false), panelRef = useRef(null);
  const onDirtyChange = useCallback(value => { dirty.current = value; }, []);
  const cases = useOptions('/cases', CasesListSchema);
  const profiles = useOptions(browseCaseId ? `/cases/${browseCaseId}/profiles` : null, ProfilesListSchema);
  const analyses = useOptions(profileId ? `/profiles/${profileId}/analyses` : null, AnalysesListSchema);
  const selectedCase = useCaseQuery(browseCaseId);

  useEffect(() => { if (panel) panelRef.current?.scrollIntoView({ block: 'nearest' }); }, [panel]);
  const canChange = useCallback(() => {
    if (dirty.current && !window.confirm('Discard the unimported profile changes?')) return false;
    dirty.current = false;
    return true;
  }, []);
  const changePanel = useCallback(next => { if (next === panel) { panelRef.current?.scrollIntoView({ block: 'nearest' }); return; } if (canChange()) onPanelChange(next); }, [panel, canChange, onPanelChange]);
  useImperativeHandle(controlRef, () => ({ open: changePanel }), [changePanel]);
  function selectProfile(id) {
    if (!id || !canChange()) return;
    onPanelChange('');
    navigate(visualiserUrl(view, { profileId: id }));
  }
  function selectAnalysis(id) {
    if (!canChange()) return;
    onPanelChange('');
    navigate(visualiserUrl(view, { analysisId: id || undefined, profileId }));
  }
  const caseItems = withCurrent(rows(cases).map(item => ({ id: item.caseId, label: item.displayLabel || item.caseId })), caseId, selectedCase.data?.caseId === caseId ? selectedCase.data?.displayLabel : caseId || 'Current case');
  const profileItems = withCurrent(rows(profiles).map(item => ({ id: item.profileId, label: profileLabel(item) })), browseCaseId === caseId ? profileId : null, profile ? profileLabel(profile) : 'Current profile');
  const analysisLabel = run => {
    const slot = (run.modules || run.slots || []).find(item => item.moduleId === view.module);
    const result = view.module ? slot?.status === 'COMPLETED' ? ` · ${view.label} ready` : slot ? ` · ${slot.status.toLowerCase()}` : ` · ${view.label} not run` : '';
    return `${run.analysisId.slice(-8)} · ${run.status}${result}`;
  };
  const analysisItems = withCurrent(rows(analyses).map(item => ({ id: item.analysisId, label: analysisLabel(item) })), analysis?.analysisId, analysis ? analysisLabel(analysis) : 'Current analysis');

  return <section className="panel visualiser-controls" aria-label="Visualiser setup">
    <div className="visualiser-controls-heading"><div><Settings2 size={16} /><strong>Data & setup</strong><span>Select data and prepare this visualiser here.</span></div><button type="button" className="icon-button" aria-label="Refresh visualiser choices" onClick={() => { cases.refetch(); if (browseCaseId) profiles.refetch(); if (profileId) analyses.refetch(); }}><RefreshCw size={15} /></button></div>
    <div className="visualiser-choice-grid">
      <Choice label="Case" query={cases} items={caseItems} value={browseCaseId} placeholder="Choose a case" onChange={id => { if (canChange()) { onPanelChange(''); setBrowseCaseId(id); } }} />
      <Choice label="Profile" query={profiles} items={profileItems} value={browseCaseId === caseId ? profileId : ''} placeholder="Choose a profile" onChange={selectProfile} />
      <Choice label="Analysis" query={analyses} items={analysisItems} value={analysis?.analysisId} placeholder="Choose a run, or configure one below" onChange={selectAnalysis} />
    </div>
    {browseCaseId && browseCaseId !== caseId && <p className="visualiser-choice-note">Choose a profile in this case to switch the visualiser.</p>}
    <div className="visualiser-setup-actions">
      {view.module && <Button className="button-small" disabled={!profileId} onClick={() => changePanel(panel === 'configure' ? '' : 'configure')}>Configure {view.label.toLowerCase()}</Button>}
      <Button className="button-outline button-small" disabled={!profileId} onClick={() => changePanel(panel === 'quality' ? '' : 'quality')}>Review profile data</Button>
      <Button className="button-outline button-small" disabled={!profileId} onClick={() => changePanel(panel === 'mutations' ? '' : 'mutations')}>Inspect mutations</Button>
      <Button className="button-outline button-small" disabled={!browseCaseId} onClick={() => changePanel(panel === 'import' ? '' : 'import')}><FileUp size={14} /> Import profile / copy-number data</Button>
    </div>
    {panel && <div className="visualiser-inline-panel" ref={panelRef}>
      <div className="visualiser-inline-heading"><strong>{({ configure: 'Analysis configuration', quality: 'Profile data & prerequisites', mutations: 'Mutation selection', import: 'Import data for this case' })[panel]}</strong><button type="button" className="icon-button" aria-label="Close visualiser setup panel" onClick={() => changePanel('')}><X size={17} /></button></div>
      <Suspense fallback={<SkeletonBlock rows={4} />}>
        {panel === 'configure' && profile && view.module && <Configure key={`${profileId}:${view.module}`} embedded profileOverride={profile} initialModules={[view.module]} onLaunched={run => { queryClient.invalidateQueries({ queryKey: ['visualiser-choices', scope] }); onPanelChange(''); navigate(visualiserUrl(view, { analysisId: run.analysisId, profileId })); }} />}
        {panel === 'quality' && profile && <Quality embedded profileOverride={profile} />}
        {panel === 'mutations' && profile && <Mutations embedded profileOverride={profile} onNavigate={() => onPanelChange('')} />}
        {['configure', 'quality', 'mutations'].includes(panel) && !profile && (profileQuery.isError ? <><ErrorNotice error={profileQuery.error} /><Button className="button-outline button-small" onClick={() => profileQuery.refetch()}>Retry profile</Button></> : <p>Loading the selected profile…</p>)}
        {panel === 'import' && (selectedCase.isLoading ? <SkeletonBlock rows={3} /> : selectedCase.isError ? <><ErrorNotice error={selectedCase.error} /><Button className="button-outline button-small" onClick={() => selectedCase.refetch()}>Retry case</Button></> : selectedCase.data?.status === 'ARCHIVED' ? <p>This case is archived. Choose an active case to import data.</p> : selectedCase.data && <ImportProfile key={browseCaseId} researchCase={selectedCase.data} preserveNavigation={href => { const target = new URL(href, window.location.origin); return target.origin === window.location.origin && visualiserViews.some(item => visualiserUrl(item, { analysisId: analysis?.analysisId, profileId }) === target.pathname); }} onDirtyChange={onDirtyChange} onPersisted={(result, run) => { queryClient.invalidateQueries({ queryKey: ['visualiser-choices', scope] }); dirty.current = false; onPanelChange(''); navigate(visualiserUrl(view, { analysisId: run?.analysisId, profileId: result.profile.profileId })); }} />)}
      </Suspense>
    </div>}
  </section>;
}
