import { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Play, Plus, RotateCcw, Sliders, X } from 'lucide-react';
import { Badge, Button, Empty, ErrorNotice } from '../../components/ui';
import { CapabilityUnavailableState, ScientificLimitationNote } from '../../components/common/StateViews';
import { resolveModuleCapability } from '../../features/capabilities/capabilityRegistry';
import { useCapabilitiesQuery, useProfileQuery, useRunCounterfactualMutation } from '../../lib/query/hooks';

export default function AnalysisCounterfactualsPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const capQuery = useCapabilitiesQuery();
  const profileQuery = useProfileQuery(analysis?.profileId);
  const cfMutation = useRunCounterfactualMutation(analysisId);

  const [maxEdits, setMaxEdits] = useState(3);
  const [overrideGene, setOverrideGene] = useState('');
  const [overrideValue, setOverrideValue] = useState(1);
  const [overrides, setOverrides] = useState({});

  const capability = resolveModuleCapability('counterfactuals', {
    capabilities: capQuery.data,
    isError: capQuery.isError,
    isLoading: capQuery.isLoading,
  });

  useEffect(() => {
    document.title = 'Counterfactual Sandbox · Helix';
  }, []);

  if (['disabled', 'unregistered', 'unavailable', 'unknown'].includes(capability.state)) {
    return (
      <div className="page-stack">
        <CapabilityUnavailableState
          title="Counterfactual Analysis"
          state={capability.state}
          reason={capability.reason}
          phase="Integrated"
        />
      </div>
    );
  }

  function addOverride(e) {
    e.preventDefault();
    const sym = overrideGene.trim().toUpperCase();
    if (!sym) return;
    setOverrides(prev => ({ ...prev, [sym]: Number(overrideValue) }));
    setOverrideGene('');
  }

  function removeOverride(gene) {
    setOverrides(prev => {
      const next = { ...prev };
      delete next[gene];
      return next;
    });
  }

  async function handleRun() {
    await cfMutation.mutateAsync({
      maxEdits: Number(maxEdits),
      ...(Object.keys(overrides).length > 0 ? { featureOverrides: overrides } : {}),
    });
  }

  const cf = cfMutation.data;

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">WHAT-IF MUTATION SANDBOX</div>
          <h1>Counterfactual Analysis</h1>
          <p>
            Minimum-cardinality feature perturbation search over the frozen 168-gene METABRIC logistic classifier.
            {profileQuery.data ? ` Profile: ${profileQuery.data.mutationCount} mutations.` : ''}
          </p>
        </div>
        <div className="page-actions">
          <Button
            className="button-outline button-small"
            onClick={() => setOverrides({})}
            disabled={Object.keys(overrides).length === 0}
          >
            <RotateCcw size={14} /> Reset overrides
          </Button>
          <Button className="button-small" loading={cfMutation.isPending} onClick={handleRun}>
            <Play size={14} /> Run counterfactual search
          </Button>
        </div>
      </div>

      <section className="panel compact-panel">
        <div className="eyebrow">HYPOTHETICAL PERTURBATION PARAMETERS</div>
        <div className="form-grid" style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label className="field">
            <span>Max gene edits (0–10)</span>
            <input
              type="number"
              min={0}
              max={10}
              value={maxEdits}
              onChange={e => setMaxEdits(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
            />
          </label>

          <form onSubmit={addOverride} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: 1 }}>
              <span>What-if gene override (e.g. TP53, PIK3CA)</span>
              <input
                type="text"
                placeholder="TP53"
                value={overrideGene}
                onChange={e => setOverrideGene(e.target.value)}
              />
            </label>
            <label className="field" style={{ width: 110 }}>
              <span>State</span>
              <select value={overrideValue} onChange={e => setOverrideValue(Number(e.target.value))}>
                <option value={1}>Mutated (1)</option>
                <option value={0}>Wildtype (0)</option>
              </select>
            </label>
            <Button type="submit" className="button-outline button-small">
              <Plus size={14} /> Add
            </Button>
          </form>
        </div>

        {Object.keys(overrides).length > 0 && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            {Object.entries(overrides).map(([gene, val]) => (
              <Badge key={gene} tone={val === 1 ? 'amber' : 'neutral'}>
                {gene}: {val === 1 ? 'Mutated (1)' : 'Wildtype (0)'}{' '}
                <button
                  type="button"
                  aria-label={`Remove ${gene}`}
                  onClick={() => removeOverride(gene)}
                  style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}
                >
                  <X size={12} />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </section>

      <ErrorNotice error={cfMutation.error} />

      {!cf ? (
        <Empty icon={Sliders} title="Run counterfactual search">
          Configure max edits or hypothetical gene overrides above, then click <strong>Run counterfactual search</strong> to
          compute threshold crossings and log-odds shifts.
        </Empty>
      ) : (
        <>
          <div className="dashboard-stats">
            <div className="stat-card">
              <div>
                <span>ORIGINAL PREDICTION</span>
                <Sliders size={17} />
              </div>
              <strong>{cf.original?.predictedClass || '—'}</strong>
              <p>
                Basal probability:{' '}
                {typeof cf.original?.basalProbability === 'number'
                  ? `${(cf.original.basalProbability * 100).toFixed(2)}%`
                  : '—'}
              </p>
            </div>

            <div className="stat-card">
              <div>
                <span>HYPOTHETICAL PREDICTION</span>
                <Sliders size={17} />
              </div>
              <strong>{cf.hypothetical?.predictedClass || cf.original?.predictedClass || '—'}</strong>
              <p>
                {cf.hypothetical
                  ? `Basal probability: ${(cf.hypothetical.basalProbability * 100).toFixed(2)}%`
                  : `Status: ${cf.status}`}
              </p>
            </div>

            <div className="stat-card">
              <div>
                <span>THRESHOLD CROSSING</span>
                <Sliders size={17} />
              </div>
              <strong>{cf.thresholdCrossed ? 'Crossed' : 'Unchanged'}</strong>
              <p>
                {typeof cf.logOddsChange === 'number'
                  ? `Log-odds delta: ${cf.logOddsChange >= 0 ? '+' : ''}${cf.logOddsChange.toFixed(4)}`
                  : `${cf.editCount ?? 0} candidate edits`}
              </p>
            </div>
          </div>

          <section className="panel cases-panel">
            <div className="panel-title">
              <div>
                <h2>
                  Minimal counterfactual edits <span className="count-pill">{cf.edits?.length ?? 0}</span>
                </h2>
                <p>Smallest set of panel indicator changes required to cross the Basal classification threshold.</p>
              </div>
              <Badge tone={cf.status === 'crossed' ? 'green' : 'amber'}>{cf.status}</Badge>
            </div>

            {!cf.edits?.length ? (
              <p style={{ padding: '0 1rem 1rem' }}>No threshold-crossing edits found within maxEdits={cf.maxEdits}.</p>
            ) : (
              <div className="table-scroll">
                <table className="case-table">
                  <thead>
                    <tr>
                      <th>GENE</th>
                      <th>ORIGINAL STATE</th>
                      <th>HYPOTHETICAL STATE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cf.edits.map(edit => (
                      <tr key={edit.featureId}>
                        <td>
                          <strong>{edit.featureId}</strong>
                        </td>
                        <td>{edit.from === 1 ? 'Mutated (1)' : 'Wildtype (0)'}</td>
                        <td>
                          <Badge tone={edit.to === 1 ? 'amber' : 'green'}>
                            {edit.to === 1 ? 'Mutated (1)' : 'Wildtype (0)'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <ScientificLimitationNote title="Research-only perturbation sandbox">
        Counterfactual gene edits represent mathematical perturbations of a frozen research logistic model, not biological
        interventions or clinical recommendations.
      </ScientificLimitationNote>
    </div>
  );
}
