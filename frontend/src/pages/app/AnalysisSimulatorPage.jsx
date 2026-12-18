import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { Box, FlaskConical, Play, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Empty, ErrorNotice } from '../../components/ui';
import { ApiErrorState, ModuleStatusNotice, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import LazyPlotlyChart from '../../components/charts/LazyPlotlyChart';
import './AnalysisSimulatorPage.css';
import { computeRelativeFractions } from '../../features/science/chartTransforms';
import {
  useProfileReadinessQuery,
  useAnalysisModuleResultQuery,
  useAnalysisSimulationsQuery,
  useAnalysisStatusQuery,
  useCreateSimulationMutation,
} from '../../lib/query/hooks';

const Twin = lazy(() => import('../../components/twin/Twin'));
export default function AnalysisSimulatorPage() {
  const [demo, setDemo] = useState(false);
  const [searchParams] = useSearchParams();
  const { analysis, profile, openVisualiserPanel } = useOutletContext() || {};
  const synthetic = profile?.sampleMetadata?.some(sample=>sample.metadata?.syntheticFixture === true || sample.cancerType === 'SYNTHETIC');
  const profileId = analysis?.profileId || profile?.profileId;
  const slots = analysis?.modules || analysis?.slots || [];
  const clonalSlot = slots.find(slot => slot.moduleId === 'clonalEvolution');
  const clonalReady = clonalSlot?.status === 'COMPLETED';
  const running = ['PENDING', 'QUEUED', 'RUNNING'].includes(clonalSlot?.status)
    || ['QUEUED', 'RUNNING'].includes(analysis?.status);
  const readiness = useProfileReadinessQuery(profileId);
  const missing = readiness.data?.clonalEvolution?.missingPrerequisites || [];

  useEffect(() => { document.title = '3D Tumour · Helix'; }, []);

  return <div className="page-stack tumour-simulator-page">
    <div className="panel tumour-simulator-heading">
      <div><div className="eyebrow">3D TUMOUR VISUALISER</div><h1>Tumour simulation workspace</h1><p>Explore inferred tumour populations and hypothetical scenarios.</p></div>
      <label>Data source<select aria-label="Simulation data source" value={demo ? 'demo' : 'live'} onChange={event => setDemo(event.target.value === 'demo')}>
        <option value="live">Current analysis</option><option value="demo">Synthetic development example</option>
      </select></label>
      {!demo && synthetic && <p>Synthetic fixture</p>}
    </div>
    {demo && <div className="info-notice" role="status"><FlaskConical size={17} /><span>Synthetic example — these populations are demonstration data, separate from this profile.</span></div>}
    {!demo && !clonalReady ? <section className="panel tumour-prerequisites">
      <span className="feature-icon"><Box size={24} /></span>
      <h2>{running ? 'Waiting for clonal analysis' : clonalSlot ? 'Clonal analysis did not complete' : 'No completed clonal analysis'}</h2>
      <p>{running ? 'The 3D view will become available when clonal evolution completes.' : 'This run has no completed clonal evolution result. A completed evidence lookup does not include the tumour populations needed for the 3D view.'}</p>
      {!running && <>
        {readiness.isLoading ? <p>Checking profile prerequisites…</p> : missing.length ? <div className="tumour-missing"><strong>Required profile data is missing</strong><ul>{missing.map(item => <li key={item}>{item}</li>)}</ul><p>Supply these measurements in Configure clonal analysis, or import an updated profile here.</p></div> : <p>Configure clonal evolution for this profile to generate the population data. Copy-number coverage, variant allele fractions, tumour purity, and explicit mutation multiplicities are required.</p>}
        {readiness.isError && <p>Profile readiness could not be checked. Review data quality before launching a run.</p>}
        <div className="page-actions">
          {profileId && <Button className="button-small" onClick={() => openVisualiserPanel?.('configure')}>Configure clonal analysis</Button>}
          {profileId && <Button className="button-outline button-small" onClick={() => openVisualiserPanel?.('quality')}>Review profile prerequisites</Button>}
          <Button className="button-outline button-small" onClick={() => setDemo(true)}><FlaskConical size={15} /> Explore synthetic example</Button>
        </div>
      </>}
    </section> : <Suspense fallback={<SkeletonBlock height={400} />}><Twin key={String(demo)} demo={demo} /></Suspense>}
    {analysis?.analysisId && (demo || clonalReady) && <details id="simulation-scenarios" className="panel tumour-advanced" open={searchParams.has('scenarios') || undefined}><summary>Advanced numerical inputs and saved runs</summary><AdvancedSimulator /></details>}
  </div>;
}
function AdvancedSimulator() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const slots = analysis?.slots || analysis?.modules || [];
  const clonalCompleted = slots.some(s => s.moduleId === 'clonalEvolution' && s.status === 'COMPLETED');

  const clonalQuery = useAnalysisModuleResultQuery(analysisId, 'clonalEvolution', { enabled: clonalCompleted });
  const simsQuery = useAnalysisSimulationsQuery(analysisId, { enabled: Boolean(analysisId) });
  const createSimMutation = useCreateSimulationMutation(analysisId);

  const clones = useMemo(() => clonalQuery.data?.result?.data?.clones || [], [clonalQuery.data]);

  const [fractions, setFractions] = useState({});
  const [growthRates, setGrowthRates] = useState({});
  const [killRates, setKillRates] = useState({});
  const [schedule, setSchedule] = useState([]);
  const [drugDraft, setDrugDraft] = useState('');
  const [startDraft, setStartDraft] = useState('0');
  const [endDraft, setEndDraft] = useState('5');
  const [daysMax, setDaysMax] = useState('10');
  const [formError, setFormError] = useState('');

  const [activeSimId, setActiveSimId] = useState('');
  const [compareSimId, setCompareSimId] = useState('');

  useEffect(() => {
    document.title = 'Simulation Laboratory · Helix';
  }, []);

  const simStatusQuery = useAnalysisStatusQuery(activeSimId, { poll: true });
  const simDone = simStatusQuery.data?.status === 'COMPLETED';
  const simResultQuery = useAnalysisModuleResultQuery(activeSimId, 'simulation', { enabled: simDone });

  const compareStatusQuery = useAnalysisStatusQuery(compareSimId, { poll: false });
  const compareDone = compareStatusQuery.data?.status === 'COMPLETED';
  const compareResultQuery = useAnalysisModuleResultQuery(compareSimId, 'simulation', { enabled: compareDone });

  function addScheduleRow() {
    const drugId = drugDraft.trim();
    const startTime = Number(startDraft);
    const endTime = Number(endDraft);
    if (!drugId || !Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
      setFormError('Enter a valid drugId and startTime < endTime.');
      return;
    }
    setFormError('');
    setSchedule(prev => [...prev, { drugId, startTime, endTime, exposure: null, exposureUnit: null }]);
    setDrugDraft('');
  }

  async function handleLaunchSimulation(e) {
    e.preventDefault();
    setFormError('');
    if (!clones.length) {
      setFormError('Completed clonalEvolution clones are required.');
      return;
    }

    const exclusivePopulationFractions = {};
    const netGrowthRatesPerDay = {};
    let sumFrac = 0;

    for (const c of clones) {
      const f = Number(fractions[c.cloneId]);
      const g = Number(growthRates[c.cloneId]);
      if (!Number.isFinite(f) || f < 0 || f > 1) {
        setFormError(`Enter an explicit initial fraction [0, 1] for clone ${c.cloneId}.`);
        return;
      }
      if (!Number.isFinite(g)) {
        setFormError(`Enter an explicit net growth rate per day for clone ${c.cloneId}.`);
        return;
      }
      exclusivePopulationFractions[c.cloneId] = f;
      netGrowthRatesPerDay[c.cloneId] = g;
      sumFrac += f;
    }

    if (sumFrac <= 0 || sumFrac > 1.0001) {
      setFormError('Exclusive population fractions must sum to > 0 and <= 1.');
      return;
    }

    const drugKillRatesPerDay = {};
    for (const item of schedule) {
      drugKillRatesPerDay[item.drugId] = {};
      for (const c of clones) {
        const k = Number(killRates[`${item.drugId}::${c.cloneId}`]);
        if (!Number.isFinite(k) || k < 0) {
          setFormError(`Enter a non-negative kill rate for ${item.drugId} on clone ${c.cloneId}.`);
          return;
        }
        drugKillRatesPerDay[item.drugId][c.cloneId] = k;
      }
    }

    const maxD = Math.max(1, Math.min(365, Number(daysMax) || 10));
    const timePoints = Array.from({ length: maxD + 1 }, (_, i) => i);

    try {
      const created = await createSimMutation.mutateAsync({
        exclusivePopulationFractions,
        scenarioConfiguration: {
          parameterProvenance: 'hypothetical',
          netGrowthRatesPerDay,
          drugKillRatesPerDay,
        },
        hypotheticalTherapySchedule: schedule,
        timePoints,
        timeUnit: 'days',
      });
      if (created?.simulationId) {
        setActiveSimId(created.simulationId);
      }
    } catch {
      // Surfaced via createSimMutation.error
    }
  }

  const simData = simResultQuery.data?.result?.data || null;
  const compareData = compareResultQuery.data?.result?.data || null;
  const simItems = simsQuery.data?.items || [];

  const trajectoryTraces = useMemo(() => {
    if (!simData) return [];
    const scheduled = simData.hypotheticalTherapySchedule?.length > 0;
    const control = simData.simulatedControl;
    const colors = ['#176ab5','#a34c31','#15806c','#7c54a1','#965900'];
    const traces = (simData.populationTrajectories || []).map(t => ({
      type: 'scatter',
      mode: 'lines+markers',
      name: scheduled ? `SIMULATED treated · ${t.cloneId}` : `SIMULATED untreated · ${t.cloneId}`,
      x: simData.timePoints,
      y: t.values,
    })).map((trace,index)=>({...trace,line:{color:colors[index%colors.length]}}));
    if (scheduled && control) {
      traces.push(...control.populationTrajectories.map((row,index)=>({
        type:'scatter',mode:'lines',name:`SIMULATED untreated · ${row.cloneId}`,
        x:simData.timePoints,y:row.values,line:{dash:'dash',color:colors[index%colors.length]},
      })));
    }
    if (simData.totalTumourBurden) {
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: scheduled ? 'SIMULATED treated total burden' : 'SIMULATED untreated total burden',
        x: simData.timePoints,
        y: simData.totalTumourBurden,
        line: { dash: 'dot', width: 2.5, color: '#183c61' },
      });
    }
    if (scheduled && control) traces.push({
      type:'scatter',mode:'lines',name:'SIMULATED untreated total burden',
      x:simData.timePoints,y:control.totalTumourBurden,line:{dash:'dashdot',width:2.5,color:'#183c61'},
    });
    return traces;
  }, [simData]);

  const compositionTraces = useMemo(() => {
    if (!simData) return [];
    const rel = computeRelativeFractions(simData.populationTrajectories, simData.totalTumourBurden);
    return rel.map(t => ({
      type: 'scatter',
      mode: 'lines',
      stackgroup: 'one',
      name: t.cloneId,
      x: simData.timePoints,
      y: t.values,
    }));
  }, [simData]);

  const comparisonCompatible =
    simData &&
    compareData &&
    simData.timeUnit === compareData.timeUnit &&
    simData.simulationId !== compareData.simulationId;

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">HYPOTHETICAL RESEARCH LABORATORY</div>
          <h1>Simulation Laboratory</h1>
          <p>
            Explicitly hypothetical ODE scenarios executed as independent child runs. Not a treatment recommendation.
          </p>
        </div>
        <Badge tone="amber">RESEARCH ONLY · HYPOTHETICAL</Badge>
      </div>

      {!clonalCompleted ? (
        <ModuleStatusNotice
          status="SKIPPED"
          code="PREREQUISITE_REQUIRED"
          message="Completed clonalEvolution results on this analysis are required before launching a simulation scenario."
        />
      ) : clonalQuery.isLoading ? (
        <SkeletonBlock rows={3} />
      ) : (
        <section className="panel compact-panel">
          <div className="eyebrow">NEW HYPOTHETICAL SCENARIO</div>
          <p className="notes-text">
            Supply explicit disjoint population fractions, net growth rates, and optional intervention schedules. No
            rates or fractions are invented automatically.
          </p>

          <form onSubmit={handleLaunchSimulation} className="page-stack">
            <div className="table-scroll">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>CLONE</th>
                    <th>OBSERVED CCF</th>
                    <th>EXCLUSIVE INITIAL FRACTION [0,1]</th>
                    <th>NET GROWTH RATE (/DAY)</th>
                  </tr>
                </thead>
                <tbody>
                  {clones.map(c => (
                    <tr key={c.cloneId}>
                      <td>
                        <strong>{c.cloneId}</strong>
                      </td>
                      <td>{c.cellularPrevalence}</td>
                      <td>
                        <input
                          aria-label={`Fraction for ${c.cloneId}`}
                          type="number"
                          step="0.01"
                          min="0"
                          max="1"
                          placeholder="Required"
                          value={fractions[c.cloneId] ?? ''}
                          onChange={e => setFractions(p => ({ ...p, [c.cloneId]: e.target.value }))}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Growth rate for ${c.cloneId}`}
                          type="number"
                          step="0.001"
                          placeholder="e.g. 0.01"
                          value={growthRates[c.cloneId] ?? ''}
                          onChange={e => setGrowthRates(p => ({ ...p, [c.cloneId]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="wizard-subsection">
              <h3>Hypothetical intervention schedule (optional)</h3>
              <div className="mult-editor">
                <input
                  aria-label="Schedule drug ID"
                  placeholder="drugId (e.g. drug:vemurafenib)"
                  value={drugDraft}
                  onChange={e => setDrugDraft(e.target.value)}
                />
                <input
                  aria-label="Start day"
                  type="number"
                  placeholder="Start day"
                  value={startDraft}
                  onChange={e => setStartDraft(e.target.value)}
                />
                <input
                  aria-label="End day"
                  type="number"
                  placeholder="End day"
                  value={endDraft}
                  onChange={e => setEndDraft(e.target.value)}
                />
                <Button type="button" className="button-outline button-small" onClick={addScheduleRow}>
                  <Plus size={14} /> Add interval
                </Button>
              </div>

              {schedule.map((item, idx) => (
                <div key={`${item.drugId}-${idx}`} className="panel compact-panel">
                  <div className="panel-title">
                    <span>
                      <code>{item.drugId}</code>: day {item.startTime} → {item.endTime} (exposure: null)
                    </span>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setSchedule(prev => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="filter-grid">
                    {clones.map(c => (
                      <label key={c.cloneId}>
                        Kill rate (/day) for {c.cloneId}
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          placeholder="Required (>=0)"
                          value={killRates[`${item.drugId}::${c.cloneId}`] ?? ''}
                          onChange={e =>
                            setKillRates(p => ({ ...p, [`${item.drugId}::${c.cloneId}`]: e.target.value }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <label style={{ maxWidth: 200 }}>
              Simulation horizon (days)
              <input type="number" min="1" max="365" value={daysMax} onChange={e => setDaysMax(e.target.value)} />
            </label>

            {formError && (
              <p className="field-error" role="alert">
                {formError}
              </p>
            )}
            <ErrorNotice error={createSimMutation.error} />

            <div className="wizard-actions">
              <Button loading={createSimMutation.isPending}>
                <Play size={16} /> Launch hypothetical simulation
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* Scenario History */}
      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Child simulation scenarios <span className="count-pill">{simItems.length}</span>
            </h2>
            <p>Select a scenario to inspect trajectories or compare two completed scenarios.</p>
          </div>
        </div>
        {simsQuery.isLoading ? (
          <SkeletonBlock rows={2} />
        ) : simsQuery.isError ? (
          <ApiErrorState error={simsQuery.error} onRetry={() => simsQuery.refetch()} />
        ) : !simItems.length ? (
          <Empty icon={FlaskConical} title="No simulation scenarios yet">
            Configure and launch a hypothetical scenario above.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>SIMULATION ID</th>
                  <th>STATUS</th>
                  <th>CREATED</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {simItems.map(s => (
                  <tr key={s.analysisId} className={activeSimId === s.analysisId ? 'selected-row' : ''}>
                    <td>
                      <code>{s.analysisId}</code>
                    </td>
                    <td>
                      <Badge tone={s.status === 'COMPLETED' ? 'green' : s.status === 'FAILED' ? 'red' : 'amber'}>
                        {s.status}
                      </Badge>
                    </td>
                    <td>{s.createdAt ? new Date(s.createdAt).toLocaleString() : '—'}</td>
                    <td className="page-actions">
                      <Button className="button-outline button-small" onClick={() => setActiveSimId(s.analysisId)}>
                        View
                      </Button>
                      {s.status === 'COMPLETED' && activeSimId && activeSimId !== s.analysisId && (
                        <Button className="button-outline button-small" onClick={() => setCompareSimId(s.analysisId)}>
                          Compare
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {activeSimId && simStatusQuery.data && !simDone && (
        <ModuleStatusNotice
          status={simStatusQuery.data.status}
          code={`Scenario ${activeSimId}`}
          message={`Child run status: ${simStatusQuery.data.status}`}
        />
      )}

      {simData && (
        <div className="pipeline-grid">
          <section className="panel compact-panel">
            <div className="eyebrow">POPULATION TRAJECTORIES (RELATIVE BURDEN)</div>
            <LazyPlotlyChart
              data={trajectoryTraces}
              layout={{
                xaxis: { title: `Time (${simData.timeUnit})` },
                yaxis: { title: simData.populationUnit || 'Relative burden' },
              }}
            />
          </section>

          <section className="panel compact-panel">
            <div className="eyebrow">RELATIVE CLONE COMPOSITION (NORMALIZED TO TOTAL BURDEN)</div>
            <LazyPlotlyChart
              data={compositionTraces}
              layout={{
                xaxis: { title: `Time (${simData.timeUnit})` },
                yaxis: { title: 'Relative fraction', range: [0, 1.02] },
              }}
            />
          </section>
        </div>
      )}

      {simData && <details className="panel compact-panel">
        <summary>Simulated scenario parameters and provenance</summary>
        <p>Rate source {simData.scenarioConfiguration?.parameterProvenance ?? 'unavailable'} · Population unit {simData.populationUnit}</p>
        {simData.modelParameters?.length > 0 && <div className="table-scroll">
          <table className="case-table"><thead><tr><th>Parameter</th><th>Value</th><th>Unit</th></tr></thead>
            <tbody>{simData.modelParameters.map((parameter,index)=><tr key={index}><td>{parameter.name}</td><td>{parameter.value}</td><td>{parameter.unit}</td></tr>)}</tbody>
          </table>
        </div>}
        <h3>Hypothetical treatment schedule</h3>
        {!simData.hypotheticalTherapySchedule?.length ? <p>No scheduled treatment</p> : <ul>
          {simData.hypotheticalTherapySchedule.map((phase,index)=><li key={index}>{phase.drugId} · {phase.startTime}–{phase.endTime} {simData.timeUnit}
            {phase.exposure != null ? ` · Exposure ${phase.exposure} ${phase.exposureUnit ?? ''}` : ''}</li>)}
        </ul>}
        {simData.uncertainty ? <p>{simData.uncertainty.method} · {simData.uncertainty.lower ?? '—'} to {simData.uncertainty.upper ?? '—'}</p> : <p>Simulation uncertainty unavailable.</p>}
        {simData.assumptions?.map(note=><p key={note}>{note}</p>)}
        {simData.simulatedControl && <details><summary>SIMULATED untreated control assumptions and parameters</summary>
          {simData.simulatedControl.assumptions.map(note=><p key={note}>{note}</p>)}
          <dl>{simData.simulatedControl.modelParameters.map(parameter=><div key={parameter.name}>
            <dt>{parameter.name}</dt><dd>{parameter.value} {parameter.unit}</dd>
          </div>)}</dl>
        </details>}
        {simData.warnings?.map((warning,index)=><p key={index}>{warning.message}</p>)}
      </details>}

      {comparisonCompatible && (
        <section className="panel compact-panel">
            <div className="eyebrow">SIMULATED SCENARIO COMPARISON (TOTAL BURDEN)</div>
          <LazyPlotlyChart
            data={[
              {
                type: 'scatter',
                mode: 'lines+markers',
                name: `Primary (${activeSimId.slice(0, 16)}…)`,
                x: simData.timePoints,
                y: simData.totalTumourBurden,
              },
              {
                type: 'scatter',
                mode: 'lines+markers',
                name: `Comparison (${compareSimId.slice(0, 16)}…)`,
                x: compareData.timePoints,
                y: compareData.totalTumourBurden,
              },
            ]}
            layout={{
              xaxis: { title: `Time (${simData.timeUnit})` },
              yaxis: { title: 'Total tumour burden' },
            }}
          />
        </section>
      )}

      <ScientificLimitationNote title="Hypothetical simulation disclaimer">
        Simulations use caller-supplied rates and disjoint initial fractions. They do not incorporate pharmacokinetics,
        clinical outcomes, or patient-specific treatment recommendations.
      </ScientificLimitationNote>
    </div>
  );
}
