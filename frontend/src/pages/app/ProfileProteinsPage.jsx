import { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, Empty, SourceLink } from '../../components/ui';
import {
  ApiErrorState,
  CapabilityUnavailableState,
  PageLoading,
  ScientificLimitationNote,
} from '../../components/common/StateViews';
import LazyMolstarViewer from '../../components/charts/LazyMolstarViewer';
import { useProfileProteinsQuery } from '../../lib/query/hooks';

export default function ProfileProteinsPage() {
  const { profileId: routeProfileId } = useParams();
  const context = useOutletContext() || {};
  const profileId = routeProfileId || context.profile?.profileId || context.analysis?.profileId;
  const proteinsQuery = useProfileProteinsQuery(profileId);
  const [geneIdx, setGeneIdx] = useState(null);
  const [structIdx, setStructIdx] = useState(0);

  useEffect(() => {
    document.title = 'Protein Explorer · Helix';
  }, []);

  if (proteinsQuery.isLoading) return <PageLoading message="Mapping protein intelligence…" />;

  if (proteinsQuery.isError) {
    if (proteinsQuery.error?.status === 413) {
      return (
        <CapabilityUnavailableState
          title="Profile exceeds Protein Explorer limits"
          state="unavailable"
          reason="Protein mapping is bounded to <= 1,000 mutations and <= 25 distinct genes per profile."
        />
      );
    }
    return <ApiErrorState error={proteinsQuery.error} onRetry={() => proteinsQuery.refetch()} />;
  }

  const proteins = proteinsQuery.data?.proteins || [];
  if (!proteins.length) {
    return (
      <Empty icon={SlidersHorizontal} title="No protein mappings available">
        No gene-annotated mutations in this profile matched UniProt protein records.
      </Empty>
    );
  }

  const selectedGeneIdx = geneIdx ?? Math.max(0, proteins.findIndex(p => p.structures?.length > 0));
  const protein = proteins[selectedGeneIdx] || proteins[0];
  const structures = protein.structures || [];
  const structure = structures[structIdx] || structures[0] || null;
  const avail = protein.availability || {};

  function residueCoverage(mut) {
    if (mut.mappingConfidence !== 'high' || typeof mut.residuePosition !== 'number' || !structure) return null;
    if (typeof structure.coverageStart !== 'number' || typeof structure.coverageEnd !== 'number') return null;
    if (typeof structure.coverageStart === 'number' && mut.residuePosition < structure.coverageStart) return false;
    if (typeof structure.coverageEnd === 'number' && mut.residuePosition > structure.coverageEnd) return false;
    return true;
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">PROTEIN STRUCTURE EXPLORER</div>
          <h1>Protein Explorer</h1>
          <p>
            Gene <strong>{protein.geneSymbol}</strong> · UniProt{' '}
            <code>{protein.uniprotAccession || 'Unmapped'}</code> · {protein.proteinName || 'Name unavailable'}
          </p>
        </div>
        <div className="page-actions"><Button className="button-outline button-small" disabled={proteinsQuery.isFetching} onClick={() => proteinsQuery.refetch()}><RefreshCw size={14} /> Refresh protein sources</Button>
        <Button className="button-outline button-small" onClick={() => context.openVisualiserPanel?.('mutations')}>Mutation Explorer</Button></div>
      </div>

      {/* Gene & Structure selectors + Provider Availability */}
      <section className="panel compact-panel">
        <div className="filter-grid">
          <label>
            Gene ({proteins.length} in profile)
            <select
              aria-label="Select gene"
              value={selectedGeneIdx}
              onChange={e => {
                setGeneIdx(Number(e.target.value));
                setStructIdx(0);
              }}
            >
              {proteins.map((p, idx) => (
                <option key={p.geneSymbol} value={idx}>
                  {p.geneSymbol} ({p.mappedMutations.length} muts · {p.structures.length} structures)
                </option>
              ))}
            </select>
          </label>

          <label>
            Structure ({structures.length} available)
            <select
              aria-label="Select structure"
              value={structIdx}
              disabled={!structures.length}
              onChange={e => setStructIdx(Number(e.target.value))}
            >
              {!structures.length ? (
                <option value={0}>No structures returned</option>
              ) : (
                structures.map((s, idx) => (
                  <option key={`${s.source}-${s.structureId}`} value={idx}>
                    {s.structureId} ({s.source === 'alphafold' ? 'Predicted AlphaFold' : 'Experimental RCSB PDB'})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        <div className="capability-pills">
          {Object.entries(avail).map(([provider, status]) => (
            <Badge key={provider} tone={status === 'available' ? 'green' : 'amber'}>
              {provider}: {status}
            </Badge>
          ))}
        </div>
      </section>

      {/* 3D Mol* Viewer or explicit unavailable state */}
      {structure ? (
        <section className="panel compact-panel">
          <div className="meta-grid" style={{ marginBottom: 14, marginTop: 0 }}>
            <div>
              <dt>Source & Type</dt>
              <dd>
                <Badge tone={structure.source === 'rcsb_pdb' ? 'green' : 'amber'}>
                  {structure.source === 'rcsb_pdb'
                    ? 'Experimentally determined (RCSB PDB)'
                    : 'Computationally predicted (AlphaFold)'}
                </Badge>
              </dd>
            </div>
            <div>
              <dt>Method / Confidence</dt>
              <dd>
                {structure.method || '—'}
                {typeof structure.resolutionAngstrom === 'number' ? ` · ${structure.resolutionAngstrom} Å` : ''}
                {typeof structure.meanPlddt === 'number' ? ` · mean pLDDT ${structure.meanPlddt}` : ''}
              </dd>
            </div>
            <div>
              <dt>Sequence coverage</dt>
              <dd>
                {typeof structure.coverageStart === 'number' && typeof structure.coverageEnd === 'number' ? `${structure.coverageStart} – ${structure.coverageEnd}` : 'Coverage unavailable'}{typeof protein.sequenceLength === 'number' ? ` (of ${protein.sequenceLength} aa)` : ''}
              </dd>
            </div>
            <div>
              <dt>Structure file</dt>
              <dd>
                <SourceLink href={structure.structureUrl}>Download {structure.format}</SourceLink>
              </dd>
            </div>
          </div>

          <LazyMolstarViewer
            structureUrl={structure.structureUrl}
            format={structure.format}
            structureId={structure.structureId}
          />
        </section>
      ) : (
        <CapabilityUnavailableState
          title={/^SYNTHETIC_GENE_\d+$/.test(protein.geneSymbol) && avail.uniprot === 'no_mapping'
            ? 'This test gene has no real protein structure'
            : `No 3D structure available for ${protein.geneSymbol}`}
          state="unavailable"
          reason={avail.uniprot === 'no_mapping'
            ? /^SYNTHETIC_GENE_\d+$/.test(protein.geneSymbol)
              ? `${protein.geneSymbol} is a placeholder in the clonal testing fixture. It does not identify a real protein, so RCSB and AlphaFold were not queried. Open a profile with real gene annotations to explore protein structures. Do not replace gene names merely to display a model.`
              : `No reviewed human UniProt protein matched ${protein.geneSymbol}. Check the gene annotation: aliases and non-protein-coding genes may not resolve. Structure providers were not queried because no protein accession was found.`
            : `No structure was returned for this gene. This can reflect missing structural data or an unavailable provider; it is not an analysis of protein damage. Provider status — UniProt: ${avail.uniprot || 'unknown'}, RCSB: ${avail.rcsb || 'unknown'}, AlphaFold: ${avail.alphafold || 'unknown'}.`}
        />
      )}

      {/* Mapped Mutations Table */}
      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>Mapped mutations ({protein.mappedMutations.length})</h2>
            <p>Residue highlighting applies only when mapping confidence is verified and within structure coverage.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="case-table">
            <thead>
              <tr>
                <th>MUTATION ID</th>
                <th>PROTEIN CHANGE</th>
                <th>RESIDUE POS</th>
                <th>MAPPING CONFIDENCE</th>
                <th>IN STRUCTURE</th>
                <th>DOMAINS</th>
              </tr>
            </thead>
            <tbody>
              {protein.mappedMutations.map(m => {
                const inRange = residueCoverage(m);
                return (
                  <tr key={m.mutationId}>
                    <td>
                      <code>{m.mutationId}</code>
                    </td>
                    <td>{m.proteinChange || '—'}</td>
                    <td>{m.residuePosition ?? 'Unmapped (null)'}</td>
                    <td>
                      <Badge tone={m.mappingConfidence === 'high' ? 'green' : 'amber'}>
                        {m.mappingConfidence}
                      </Badge>
                    </td>
                    <td>{inRange === null ? 'Coverage unverified' : inRange ? 'Verified in coverage' : 'Outside structure coverage'}</td>
                    <td>{m.inDomains?.length ? m.inDomains.join(', ') : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ScientificLimitationNote title="Wild-type structure interpretation">
        {protein.structureInterpretation ||
          'Reference or predicted wild-type structures only; no mutation-specific conformation calculation or severity score is performed.'}
      </ScientificLimitationNote>
    </div>
  );
}
