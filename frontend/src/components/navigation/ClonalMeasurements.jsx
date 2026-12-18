import { useState } from 'react';
import './VisualiserControls.css';
import { useProfileMutationsQuery } from '../../lib/query/hooks';
import { ApiErrorState, SkeletonBlock } from '../common/StateViews';
import { Button } from '../ui';

export default function ClonalMeasurements({ profile, purity, onPurity, values, onValues }) {
  const [page, setPage] = useState(1);
  const query = useProfileMutationsQuery(profile?.profileId, { page, limit: 25 });
  const rows = query.data?.items || [];
  function change(id, key, value) {
    const next = { ...values, [id]: { ...values[id], [key]: value } };
    if (value === '') delete next[id][key];
    if (!Object.keys(next[id]).length) delete next[id];
    onValues(next);
  }
  return <section className="panel compact-panel clonal-measurements">
    <div className="eyebrow">CLONAL INPUTS</div><h3>Supply measured inputs for this run</h3>
    <p className="notes-text">Stored values appear as hints. Enter only documented measurements to replace or complete them for this analysis. These inputs stay in the run configuration; the imported profile is preserved.</p>
    <label className="clonal-purity-field">Tumour purity (fraction, 0–1)<input type="number" min="0.000001" max="1" step="any" aria-label="Run tumour purity" value={purity} placeholder={String(profile?.sampleMetadata?.[0]?.tumourPurity ?? 'Required')} onChange={e => onPurity(e.target.value)} /></label>
    {query.isLoading ? <SkeletonBlock rows={3} /> : query.isError ? <ApiErrorState error={query.error} onRetry={() => query.refetch()} /> : <>
      <div className="clonal-input-table"><table><thead><tr><th>Mutation</th><th>Location</th><th>VAF (fraction, 0–1)</th><th>Total copy number</th><th>Mutation multiplicity</th></tr></thead><tbody>{rows.map(row => <tr key={row.mutationId}>
        <td>{row.gene || row.mutationId.slice(-8)} {row.proteinChange || ''}</td><td>{row.chromosome}:{row.position}</td>
        <td><input type="number" min="0" max="1" step="any" aria-label={`VAF ${row.mutationId}`} value={values[row.mutationId]?.vaf ?? ''} placeholder={String(row.vaf ?? 'Required')} onChange={e => change(row.mutationId, 'vaf', e.target.value)} /></td>
        <td><input type="number" min="0.000001" step="any" aria-label={`Copy number ${row.mutationId}`} value={values[row.mutationId]?.totalCopyNumber ?? ''} placeholder={String(row.totalCopyNumber ?? 'From segment or required')} onChange={e => change(row.mutationId, 'totalCopyNumber', e.target.value)} /></td>
        <td><input type="number" min="0.000001" step="any" aria-label={`Multiplicity ${row.mutationId}`} value={values[row.mutationId]?.mutationMultiplicity ?? ''} placeholder={String(profile?.sampleMetadata?.[0]?.metadata?.clonality?.mutationMultiplicities?.[row.mutationId] ?? 'Use stored/common value')} onChange={e => change(row.mutationId, 'mutationMultiplicity', e.target.value)} /></td>
      </tr>)}</tbody></table></div>
      {(query.data?.pagination?.total || 0) > 25 && <div className="wizard-actions"><Button className="button-outline button-small" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous mutations</Button><span>Page {page}</span><Button className="button-outline button-small" disabled={page * 25 >= query.data.pagination.total} onClick={() => setPage(p => p + 1)}>Next mutations</Button></div>}
    </>}
  </section>;
}
