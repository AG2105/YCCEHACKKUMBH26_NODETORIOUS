import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Badge, SourceLink } from '../../components/ui';
import { ApiErrorState } from '../../components/common/StateViews';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import {
  useAnalysisModuleResultQuery,
  useAnalysisSimulationsQuery,
  useAnalysisStatusQuery,
  useCaseResearchQuery,
  useProfileAnalysesQuery,
  useUserScope,
  CASE_RESEARCH_MODULES,
} from '../../lib/query/hooks';

const humanize = value => value?.replaceAll('_', ' ');
const percent = value => typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : 'Unavailable';
const number = value => typeof value === 'number' ? value.toPrecision(4) : 'Unavailable';

function ResultCard({ title, to, action, children }) {
  return <section className="panel module-card">
    <h3>{title}</h3>
    {children}
    {to && <Link className="source-link" to={to}>{action}</Link>}
  </section>;
}

function ModuleState({ slot, query, hasRun, missing }) {
  if (!slot) return <p>{hasRun ? 'No result for this analysis.' : 'Awaiting analysis.'}</p>;
  if (missing && slot.skipReason === 'MISSING_INPUT_FIELDS') return <p>{missing}</p>;
  if (slot.status !== 'COMPLETED') {
    const detail = slot.errors?.[0]?.message || humanize(slot.skipReason) || slot.message;
    return <p>{humanize(slot.status)}{detail && ` · ${detail}`}</p>;
  }
  if (query.isPending) return <p role="status">Loading result…</p>;
  if (query.isError) return <ApiErrorState error={query.error} onRetry={query.refetch} />;
  return <p>Result unavailable.</p>;
}

function StageState({ stage }) {
  if (stage?.reasons?.includes('somatic_provenance_required')) return <span>Requires a verified somatic mutation file.</span>;
  return <span>{humanize(stage?.status === 'prediction_unavailable' ? 'unavailable' : stage?.status) || 'Unavailable'}
    {stage?.reasons?.length > 0 && ` · ${stage.reasons.map(humanize).join(', ')}`}</span>;
}

function SignatureSummary({ label, family, spectrum, fit }) {
  const data = fit?.data;
  const weights = data?.signatures ?? Object.entries(data?.attributedCounts ?? {}).map(
    ([signatureId, attributedMutationCount]) => ({ signatureId, attributedMutationCount }),
  );
  const active = weights.filter(row => row.attributedMutationCount > 0)
    .sort((a, b) => b.attributedMutationCount - a.attributedMutationCount);
  const total = active.reduce((sum, row) => sum + row.attributedMutationCount, 0);
  const repairId = family === 'sbs' ? 'SBS3' : 'ID6';
  const featured = active.slice(0, 3);
  const repairFit = active.find(row => row.signatureId === repairId);
  if (repairFit && !featured.includes(repairFit)) featured.push(repairFit);

  return <div>
    <h4>{label}</h4>
    <p>{spectrum?.data ? `${spectrum.data.accepted.toLocaleString()} classified mutations` : <StageState stage={spectrum} />}</p>
    {data ? <>
      <p>{data.referenceVersion ?? data.reference} · Reconstruction cosine {number(data.reconstruction?.cosineSimilarity ?? data.reconstructionCosine)}</p>
      {featured.length ? <ul className="plain-list">{featured.map(row => <li key={row.signatureId}>
        <SourceLink href={`https://cancer.sanger.ac.uk/signatures/${family}/${row.signatureId.toLowerCase()}/`}>
          {row.signatureId}
        </SourceLink>{' '}{percent(row.exposure ?? row.attributedMutationCount / total)}
        {row.signatureId === repairId && ' · Proposed COSMIC aetiology is defective homologous recombination repair'}
      </li>)}</ul> : <p>No positive fitted exposure.</p>}
    </> : <p>Activity fit · <StageState stage={fit} /></p>}
  </div>;
}

function PathwaySummary({ enrichment, network }) {
  const ora = enrichment?.data;
  const top = ora?.pathways?.[0];
  const coverage = network?.data?.observedGraphCoverage;
  return <>
    <p>Reactome enrichment · {ora?.pathways ? `${ora.testedPathways.toLocaleString()} pathways tested` : <StageState stage={enrichment} />}</p>
    {top && <p><SourceLink href={`https://reactome.org/content/detail/${encodeURIComponent(top.pathwayId)}`}>{top.name}</SourceLink>
      {' · '}p {number(top.pValue)} · q {number(top.qValue)}
      {top.affectedGenes.length > 0 && ` · ${top.affectedGenes.slice(0, 5).join(', ')}`}</p>}
    <p>STRING propagation · {coverage
      ? `${coverage.query_genes_in_graph} of ${coverage.query_genes} query genes covered`
      : <StageState stage={network} />}</p>
  </>;
}

function RunResults({ run }) {
  const analysisId = run?.analysisId;
  const scope = useUserScope();
  const status = useAnalysisStatusQuery(analysisId, { poll: true });
  const analysis = status.data ?? run;
  const slots = analysis?.slots ?? analysis?.modules ?? [];
  const tumor = slots.find(slot => slot.moduleId === 'tumorResearch');
  const clones = slots.find(slot => slot.moduleId === 'clonalEvolution');
  const resistance = slots.find(slot => slot.moduleId === 'resistanceForecast');
  const evidence = slots.find(slot => slot.moduleId === 'clinicalEvidence');
  const knowledgeGraph = slots.find(slot => slot.moduleId === 'knowledgeGraph');
  const completedCount = slots.filter(slot => slot.status === 'COMPLETED').length;
  const tumorQuery = useAnalysisModuleResultQuery(analysisId, 'tumorResearch', { enabled: tumor?.status === 'COMPLETED' });
  const cloneQuery = useAnalysisModuleResultQuery(analysisId, 'clonalEvolution', { enabled: clones?.status === 'COMPLETED' });
  const resistanceQuery = useAnalysisModuleResultQuery(analysisId, 'resistanceForecast', { enabled: resistance?.status === 'COMPLETED' });
  const evidenceQuery = useAnalysisModuleResultQuery(analysisId, 'clinicalEvidence', { enabled: evidence?.status === 'COMPLETED' });
  const clinicalReportQuery = useQuery({
    queryKey: queryKeys.analysisClinicalEvidence(scope, analysisId),
    queryFn: ({ signal }) => api(`/analyses/${analysisId}/clinical-evidence`, { signal }),
    enabled: Boolean(analysisId) && evidence?.status === 'COMPLETED',
    retry: false,
    staleTime: 60_000,
  });
  const simulations = useAnalysisSimulationsQuery(analysisId, { enabled: clones?.status === 'COMPLETED' });
  const stages = tumorQuery.data?.result?.data?.stages;
  const cloneRows = cloneQuery.data?.result?.data?.clones;
  const unresolvedCount = cloneRows ? cloneRows.filter(clone => clone.classification === 'UNRESOLVED').length : 0;
  const pairs = resistanceQuery.data?.result?.data?.relationships;
  const evidenceRecords = evidenceQuery.data?.result?.data;
  const crossContextCount = (clinicalReportQuery.data?.results ?? []).reduce((sum, outcome) => {
    const items = [...(outcome.evidence ?? []), ...(outcome.assertions ?? [])];
    return sum + items.filter(item => !item.match?.directlyApplicable && !item.publication?.retracted).length;
  }, 0);
  const base = `/app/analyses/${analysisId}`;
  const signaturesRoute = !tumor && !slots.some(slot => slot.moduleId === 'signatures') ? undefined : `${base}/signatures`;
  const pathwaysRoute = !tumor && !slots.some(slot => slot.moduleId === 'pathways') ? undefined : `${base}/pathways`;
  const tone = analysis?.status === 'COMPLETED' ? 'green' : analysis?.status === 'FAILED' ? 'red' : 'amber';
  const hasRun = Boolean(run);
  return <>
    {analysis && <div className="page-actions">
      <Badge tone={tone}>{humanize(analysis.status)}</Badge>
      {slots.length > 0 && <span className="muted">{completedCount} / {slots.length} modules completed</span>}
      <Link className="source-link" to={base}>Open analysis and execution details</Link>
      {knowledgeGraph?.status === 'COMPLETED' && <Link className="source-link" to={`${base}/knowledge-graph`}>Open knowledge graph</Link>}
    </div>}
    {status.isError && <ApiErrorState error={status.error} onRetry={status.refetch} />}
    {tumorQuery.data?.result?.data?.input?.predictionContext?.syntheticFixture && <p>Synthetic fixture</p>}
    <div className="module-grid">
      <ResultCard title="SBS96 and ID83 COSMIC signatures" to={signaturesRoute} action="Open SBS96 and ID83 charts">
        {stages ? <>
          <SignatureSummary label="SBS96" family="sbs" spectrum={stages.sbs96_spectrum} fit={stages.sbs96_activities} />
          <SignatureSummary label="ID83 indels" family="id" spectrum={stages.id83_spectrum} fit={stages.id83_activities} />
        </> : tumor || !signaturesRoute ? <ModuleState slot={tumor} query={tumorQuery} hasRun={hasRun} /> : <p>Open the saved canonical signature result.</p>}
      </ResultCard>
      <ResultCard title="Pathway disruption map" to={pathwaysRoute} action="Open Reactome hits and STRING network">
        {stages ? <PathwaySummary enrichment={stages.reactome_enrichment} network={stages.string_influence} />
          : tumor || !pathwaysRoute ? <ModuleState slot={tumor} query={tumorQuery} hasRun={hasRun} /> : <p>Open the saved canonical pathway result.</p>}
      </ResultCard>
      <ResultCard title="Research subtype and explanation" to={tumor && `${base}/predictions`} action="Open model explanation">
        {stages ? <p>{stages.prediction?.data
          ? `${stages.prediction.data.predicted_class} · Basal probability ${percent(stages.prediction.data.basal_probability)}`
          : <StageState stage={stages.prediction} />}</p> : <ModuleState slot={tumor} query={tumorQuery} hasRun={hasRun} />}
      </ResultCard>
      <ResultCard title="Trunk and branch clones" to={clones && `${base}/evolution`} action="Open clone tree, CCF and VAF">
        {cloneRows ? <p>{cloneRows.length} clones · {cloneRows.filter(clone => clone.classification === 'TRUNK').length} trunk · {cloneRows.filter(clone => clone.classification === 'BRANCH').length} branch{unresolvedCount > 0 ? ` · ${unresolvedCount} unresolved` : ''}</p>
          : <ModuleState slot={clones} query={cloneQuery} hasRun={hasRun}
              missing="Clonal analysis needs consistent VAF, tumour purity, copy number, and mutation multiplicity." />}
      </ResultCard>
      <ResultCard title="Resistance and therapy rotation" to={resistance && `${base}/resistance`} action="Open clone–drug matrix">
        {pairs ? <p>{pairs.filter(pair => pair.status === 'SUPPORTED' && typeof pair.score === 'number').length} supported quantitative pairs of {pairs.length} evaluated.</p>
          : resistance?.skipReason === 'DEPENDENCY_FAILURE' ? <p>Resistance analysis needs a completed clonal result.</p>
            : <ModuleState slot={resistance} query={resistanceQuery} hasRun={hasRun}
              missing="Resistance analysis needs drug IDs from documented response assays or supplied analysis inputs." />}
        {clones ? <>
          {simulations.data && <p>Completed simulation scenarios · {simulations.data.items.filter(item => item.status === 'COMPLETED').length}</p>}
          {simulations.isError && <p role="alert">Saved simulation scenarios could not be loaded.</p>}
          <Link className="source-link" to={`${base}/simulator?scenarios=1#simulation-scenarios`}>Open fishplot and therapy schedule</Link>
        </> : <p>Fishplot and therapy rotation require a completed clonal analysis.</p>}
      </ResultCard>
      <ResultCard title="Grounded CIViC therapy evidence" to={evidence && `${base}/evidence`} action="Open clinical evidence board">
        {Array.isArray(evidenceRecords) ? <>
          <p>{evidenceRecords.length} context-matched evidence records.{crossContextCount > 0 ? ` ${crossContextCount} cross-context CIViC records retrieved.` : ''}</p>
          {evidenceRecords.slice(0, 2).map(record => <p key={record.evidenceId}>
            <SourceLink href={record.sourceUrl}>{record.sourceDatabase} · {record.sourceRecordId}</SourceLink>
          </p>)}
        </> : <ModuleState slot={evidence} query={evidenceQuery} hasRun={hasRun} />}
      </ResultCard>
    </div>
  </>;
}

function ProfileResults({ profile, isArchived }) {
  const [page, setPage] = useState(1);
  const [selectedRunId, setSelectedRunId] = useState('');
  const query = useProfileAnalysesQuery(profile.profileId, { page });
  const savedRuns = query.data?.items ?? [];
  const hasAllModules = item => CASE_RESEARCH_MODULES.every(
    id => (item.slots ?? item.modules ?? []).some(slot => slot.moduleId === id),
  );
  const isCompletedRun = item => hasAllModules(item) && CASE_RESEARCH_MODULES.every(
    id => (item.slots ?? item.modules ?? []).find(slot => slot.moduleId === id)?.status === 'COMPLETED',
  );
  const fullRun = savedRuns.find(isCompletedRun) ?? savedRuns.find(hasAllModules);
  const shouldQueue = !isArchived && page === 1 && query.isSuccess && !fullRun;
  const automatic = useCaseResearchQuery(profile.profileId, shouldQueue);
  const autoRun = page === 1 ? automatic.data : null;
  const runs = autoRun && !savedRuns.some(item => item.analysisId === autoRun.analysisId)
    ? [autoRun, ...savedRuns] : savedRuns;
  const hasOlderRuns = Boolean(query.data && page * (query.data.pagination.limit ?? 20) < query.data.pagination.total);
  const run = runs.find(item => item.analysisId === selectedRunId) ?? fullRun ?? autoRun ?? (shouldQueue ? undefined : runs[0]);
  const base = `/app/profiles/${profile.profileId}`;
  return <>
    <div className="page-actions">
      <Link className="source-link" to={`${base}/quality`}>Input quality, copy number and provenance</Link>
      <Link className="source-link" to={`${base}/mutations`}>Variants and VAF</Link>
    </div>
    {shouldQueue && automatic.isPending && <p role="status">Queuing MED-03 analysis…</p>}
    {shouldQueue && automatic.isError && <ApiErrorState title="Could not queue MED-03 analysis" error={automatic.error} onRetry={automatic.refetch} />}
    {query.isPending ? <p role="status">Loading saved analyses…</p>
      : query.isError ? <ApiErrorState error={query.error} onRetry={query.refetch} />
      : !runs.length ? null
      : <label className="field">
        Analysis run
        <select value={run?.analysisId ?? ''} onChange={event => setSelectedRunId(event.target.value)}>
          {!run && <option value="" disabled>Select a saved run</option>}
          {runs.map(item => <option key={item.analysisId} value={item.analysisId}>
            {item.createdAt ? new Date(item.createdAt).toLocaleString() : item.analysisId} · {(item.slots ?? item.modules ?? []).map(slot => slot.moduleId).join(', ')}
          </option>)}
        </select>
      </label>}
    {(page > 1 || hasOlderRuns) &&
      <div className="page-actions">
        <button className="button button-outline button-small" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer runs</button>
        <button className="button button-outline button-small" disabled={!hasOlderRuns}
          onClick={() => setPage(page + 1)}>Older runs</button>
      </div>}
    {(run || query.isSuccess) && <RunResults run={run} />}
  </>;
}

export default function CaseResearchBoard({ profiles, isArchived }) {
  const [searchParams] = useSearchParams();
  const [selectedProfileId, setSelectedProfileId] = useState(searchParams.get('profile') ?? '');
  const profile = profiles.find(item => item.profileId === selectedProfileId) ?? profiles[0];
  return <section className="panel compact-panel page-stack case-research-board" aria-labelledby="case-research-title">
    <h2 id="case-research-title">MED-03 oncology research board</h2>
    {profile ? <>
      {profiles.length > 1 && <label className="field">
        Mutation profile
        <select value={profile.profileId} onChange={event => setSelectedProfileId(event.target.value)}>
          {profiles.map(item => <option key={item.profileId} value={item.profileId}>
            {item.displayLabel || item.sampleMetadata?.[0]?.sampleId || item.profileId}
          </option>)}
        </select>
      </label>}
      <ProfileResults key={profile.profileId} profile={profile} isArchived={isArchived} />
    </> : <>
      <p>Import a MAF or VCF mutation profile to generate case results.</p>
      <RunResults />
    </>}
  </section>;
}
