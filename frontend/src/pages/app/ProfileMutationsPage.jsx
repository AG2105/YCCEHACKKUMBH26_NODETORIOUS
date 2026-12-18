import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { Columns3, Microscope, RotateCcw, X } from 'lucide-react';
import { Badge, Button, Empty } from '../../components/ui';
import { ApiErrorState, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import { useProfileMutationsQuery } from '../../lib/query/hooks';

const CHROMOSOMES = [
  ...Array.from({ length: 22 }, (_, i) => String(i + 1)),
  'X',
  'Y',
  'MT',
];
const VARIANT_TYPES = ['SBS', 'MNV', 'INS', 'DEL', 'COMPLEX'];

function useDebouncedValue(value, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export default function ProfileMutationsPage({ profileOverride, embedded = false, onNavigate } = {}) {
  const { profileId: routeProfileId, analysisId } = useParams();
  const profileId = profileOverride?.profileId || routeProfileId;
  const [searchParams, setSearchParams] = useSearchParams();

  const [geneInput, setGeneInput] = useState(() => searchParams.get('gene') || '');
  const [minVafInput, setMinVafInput] = useState(() => searchParams.get('minVaf') || '');
  const [maxVafInput, setMaxVafInput] = useState(() => searchParams.get('maxVaf') || '');
  const [startInput, setStartInput] = useState(() => searchParams.get('start') || '');
  const [endInput, setEndInput] = useState(() => searchParams.get('end') || '');

  const chromosome = searchParams.get('chromosome') || '';
  const variantType = searchParams.get('variantType') || '';
  const hasVaf = searchParams.get('hasVaf') || '';
  const hasCopyNumber = searchParams.get('hasCopyNumber') || '';
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const limit = [25, 50, 100].includes(Number(searchParams.get('limit')))
    ? Number(searchParams.get('limit'))
    : 25;

  const debouncedGene = useDebouncedValue(geneInput.trim().toUpperCase());
  const debouncedMinVaf = useDebouncedValue(minVafInput.trim());
  const debouncedMaxVaf = useDebouncedValue(maxVafInput.trim());
  const debouncedStart = useDebouncedValue(startInput.trim());
  const debouncedEnd = useDebouncedValue(endInput.trim());

  const [selectedMutation, setSelectedMutation] = useState(null);
  const [showColMenu, setShowColMenu] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState({
    mutationId: false,
    variantClassification: true,
    readCounts: true,
  });

  useEffect(() => {
    if (!embedded) document.title = 'Mutation Explorer · Helix';
  }, [embedded]);

  // Sync debounced text inputs into URL search params.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    const pairs = [
      ['gene', debouncedGene],
      ['minVaf', debouncedMinVaf],
      ['maxVaf', debouncedMaxVaf],
      ['start', debouncedStart],
      ['end', debouncedEnd],
    ];
    let changed = false;
    for (const [k, v] of pairs) {
      if ((next.get(k) || '') !== v) {
        if (v) next.set(k, v);
        else next.delete(k);
        changed = true;
      }
    }
    if (changed) {
      next.set('page', '1');
      setSearchParams(next, { replace: true });
    }
  }, [debouncedGene, debouncedMinVaf, debouncedMaxVaf, debouncedStart, debouncedEnd, searchParams, setSearchParams]);

  const queryFilters = useMemo(() => {
    const f = { page, limit };
    if (debouncedGene) f.gene = debouncedGene;
    if (chromosome) f.chromosome = chromosome;
    if (variantType) f.variantType = variantType;
    if (hasVaf) f.hasVaf = hasVaf;
    if (hasCopyNumber) f.hasCopyNumber = hasCopyNumber;
    if (debouncedMinVaf !== '' && hasVaf !== 'false') f.minVaf = debouncedMinVaf;
    if (debouncedMaxVaf !== '' && hasVaf !== 'false') f.maxVaf = debouncedMaxVaf;
    if (debouncedStart !== '') f.start = debouncedStart;
    if (debouncedEnd !== '') f.end = debouncedEnd;
    return f;
  }, [
    page,
    limit,
    debouncedGene,
    chromosome,
    variantType,
    hasVaf,
    hasCopyNumber,
    debouncedMinVaf,
    debouncedMaxVaf,
    debouncedStart,
    debouncedEnd,
  ]);

  const mutationsQuery = useProfileMutationsQuery(profileId, queryFilters);
  const rows = mutationsQuery.data?.items || [];
  const total = mutationsQuery.data?.pagination?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next);
  }

  function clearAllFilters() {
    setGeneInput('');
    setMinVafInput('');
    setMaxVafInput('');
    setStartInput('');
    setEndInput('');
    setSearchParams(new URLSearchParams({ page: '1', limit: String(limit) }));
  }

  const columns = useMemo(
    () => [
      {
        id: 'mutationId',
        header: 'MUTATION ID',
        accessorKey: 'mutationId',
        cell: info => <code>{info.getValue()}</code>,
      },
      {
        id: 'gene',
        header: 'GENE',
        accessorKey: 'gene',
        cell: info => <strong>{info.getValue() || '—'}</strong>,
      },
      {
        id: 'chromosome',
        header: 'CHR',
        accessorKey: 'chromosome',
        cell: info => info.getValue() || '—',
      },
      {
        id: 'position',
        header: 'POSITION',
        accessorKey: 'position',
        cell: info => (typeof info.getValue() === 'number' ? info.getValue().toLocaleString() : '—'),
      },
      {
        id: 'alleles',
        header: 'REF / ALT',
        cell: ({ row }) =>
          `${row.original.referenceAllele || '—'} → ${row.original.alternateAllele || '—'}`,
      },
      {
        id: 'variantType',
        header: 'TYPE',
        accessorKey: 'variantType',
        cell: info => (info.getValue() ? <Badge>{info.getValue()}</Badge> : '—'),
      },
      {
        id: 'variantClassification',
        header: 'CLASSIFICATION',
        accessorKey: 'variantClassification',
        cell: info => info.getValue() || '—',
      },
      {
        id: 'proteinChange',
        header: 'PROTEIN',
        accessorKey: 'proteinChange',
        cell: info => <code>{info.getValue() || '—'}</code>,
      },
      {
        id: 'readCounts',
        header: 'REF / ALT READS',
        cell: ({ row }) => {
          const r = row.original.referenceReadCount;
          const a = row.original.alternateReadCount;
          return typeof r === 'number' || typeof a === 'number' ? `${r ?? '—'} / ${a ?? '—'}` : '—';
        },
      },
      {
        id: 'vaf',
        header: 'VAF',
        accessorKey: 'vaf',
        cell: info => (typeof info.getValue() === 'number' ? info.getValue().toFixed(4) : '—'),
      },
      {
        id: 'totalCopyNumber',
        header: 'COPY NO.',
        accessorKey: 'totalCopyNumber',
        cell: ({ row }) => {
          const t = row.original.totalCopyNumber;
          const m = row.original.minorCopyNumber;
          if (typeof t !== 'number') return '—';
          return typeof m === 'number' ? `${t} (minor ${m})` : String(t);
        },
      },
    ],
    [],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: totalPages,
  });

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">GENOMIC PROFILE EXPLORER</div>
          {embedded ? <h2>Mutation Explorer</h2> : <h1>Mutation Explorer</h1>}
          <p>Server-paginated and filtered normalized variants. Missing values remain unknown (—), never zero.</p>
        </div>
        <div className="page-actions">
          <Button className="button-outline button-small" onClick={() => setShowColMenu(v => !v)}>
            <Columns3 size={15} /> Columns
          </Button>
          <Button className="button-outline button-small" onClick={clearAllFilters}>
            <RotateCcw size={15} /> Clear filters
          </Button>
        </div>
      </div>

      {showColMenu && (
        <div className="panel compact-panel col-menu">
          <div className="eyebrow">VISIBLE COLUMNS</div>
          <div className="col-toggles">
            {table.getAllLeafColumns().map(col => (
              <label key={col.id} className="checkbox-label">
                <input
                  type="checkbox"
                  checked={col.getIsVisible()}
                  onChange={col.getToggleVisibilityHandler()}
                />
                {String(col.columnDef.header)}
              </label>
            ))}
          </div>
        </div>
      )}

      <section className="panel compact-panel">
        <div className="filter-grid">
          <label>
            Gene symbol
            <input
              aria-label="Filter by gene"
              value={geneInput}
              onChange={e => setGeneInput(e.target.value)}
              placeholder="e.g. BRAF"
            />
          </label>

          <label>
            Chromosome
            <select
              aria-label="Filter by chromosome"
              value={chromosome}
              onChange={e => updateParam('chromosome', e.target.value)}
            >
              <option value="">All chromosomes</option>
              {CHROMOSOMES.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label>
            Variant type
            <select
              aria-label="Filter by variant type"
              value={variantType}
              onChange={e => updateParam('variantType', e.target.value)}
            >
              <option value="">All types</option>
              {VARIANT_TYPES.map(vt => (
                <option key={vt} value={vt}>
                  {vt}
                </option>
              ))}
            </select>
          </label>

          <label>
            VAF availability
            <select
              aria-label="Filter by VAF availability"
              value={hasVaf}
              onChange={e => updateParam('hasVaf', e.target.value)}
            >
              <option value="">Any</option>
              <option value="true">Has VAF</option>
              <option value="false">Missing VAF</option>
            </select>
          </label>

          <label>
            Copy-number availability
            <select
              aria-label="Filter by copy number availability"
              value={hasCopyNumber}
              onChange={e => updateParam('hasCopyNumber', e.target.value)}
            >
              <option value="">Any</option>
              <option value="true">Has copy number</option>
              <option value="false">Missing copy number</option>
            </select>
          </label>

          <label>
            Min VAF
            <input
              aria-label="Minimum VAF"
              type="number"
              step="0.01"
              min="0"
              max="1"
              disabled={hasVaf === 'false'}
              value={minVafInput}
              onChange={e => setMinVafInput(e.target.value)}
              placeholder="0.00"
            />
          </label>

          <label>
            Max VAF
            <input
              aria-label="Maximum VAF"
              type="number"
              step="0.01"
              min="0"
              max="1"
              disabled={hasVaf === 'false'}
              value={maxVafInput}
              onChange={e => setMaxVafInput(e.target.value)}
              placeholder="1.00"
            />
          </label>

          <label>
            Start position
            <input
              aria-label="Start position"
              type="number"
              min="1"
              value={startInput}
              onChange={e => setStartInput(e.target.value)}
              placeholder="bp"
            />
          </label>

          <label>
            End position
            <input
              aria-label="End position"
              type="number"
              min="1"
              value={endInput}
              onChange={e => setEndInput(e.target.value)}
              placeholder="bp"
            />
          </label>
        </div>
      </section>

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Mutations <span className="count-pill">{total.toLocaleString()}</span>
            </h2>
            <p>Click any row to inspect full normalized variant details.</p>
          </div>
          <label className="inline-select">
            Rows per page
            <select
              aria-label="Page size"
              value={limit}
              onChange={e => updateParam('limit', e.target.value)}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </label>
        </div>

        {mutationsQuery.isLoading ? (
          <SkeletonBlock rows={5} />
        ) : mutationsQuery.isError ? (
          <ApiErrorState error={mutationsQuery.error} onRetry={() => mutationsQuery.refetch()} />
        ) : !rows.length ? (
          <Empty icon={Microscope} title="No mutations match these filters">
            Adjust or clear your filter criteria to inspect other records in this profile.
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table mutation-table">
              <thead>
                {table.getHeaderGroups().map(hg => (
                  <tr key={hg.id}>
                    {hg.headers.map(h => (
                      <th key={h.id}>
                        {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map(row => {
                  const isSelected = selectedMutation?.mutationId === row.original.mutationId;
                  return (
                    <tr
                      key={row.id}
                      className={`clickable-row ${isSelected ? 'selected-row' : ''}`}
                      onClick={() => setSelectedMutation(isSelected ? null : row.original)}
                    >
                      {row.getVisibleCells().map(cell => (
                        <td key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="pagination">
            <span>
              Page {page} of {totalPages} ({total.toLocaleString()} matching)
            </span>
            <button type="button" disabled={page <= 1} onClick={() => updateParam('page', String(page - 1))}>
              Previous
            </button>
            <button type="button" disabled={page >= totalPages} onClick={() => updateParam('page', String(page + 1))}>
              Next
            </button>
          </div>
        )}
      </section>

      {selectedMutation && (
        <section className="panel compact-panel" aria-label="Selected mutation details">
          <div className="panel-title">
            <div>
              <h2>
                Variant detail: {selectedMutation.gene || 'Unknown gene'} {selectedMutation.proteinChange || ''}
              </h2>
              <p>
                <code>{selectedMutation.mutationId}</code>
              </p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close mutation detail"
              onClick={() => setSelectedMutation(null)}
            >
              <X size={18} />
            </button>
          </div>

          <dl className="meta-grid">
            <div>
              <dt>Genomic locus</dt>
              <dd>
                chr{selectedMutation.chromosome || '—'}:{selectedMutation.position ?? '—'}
                {selectedMutation.endPosition ? `–${selectedMutation.endPosition}` : ''} (
                {selectedMutation.genomeBuild || '—'})
              </dd>
            </div>
            <div>
              <dt>Alleles</dt>
              <dd>
                {selectedMutation.referenceAllele || '—'} → {selectedMutation.alternateAllele || '—'}
              </dd>
            </div>
            <div>
              <dt>Classification / Type</dt>
              <dd>
                {selectedMutation.variantClassification || '—'} / {selectedMutation.variantType || '—'}
              </dd>
            </div>
            <div>
              <dt>Read depth (Ref / Alt / Total)</dt>
              <dd>
                {selectedMutation.referenceReadCount ?? '—'} / {selectedMutation.alternateReadCount ?? '—'} /{' '}
                {selectedMutation.totalReadDepth ?? '—'}
              </dd>
            </div>
            <div>
              <dt>VAF</dt>
              <dd>{typeof selectedMutation.vaf === 'number' ? selectedMutation.vaf : 'Not available (null)'}</dd>
            </div>
            <div>
              <dt>Copy number (Total / Minor)</dt>
              <dd>
                {selectedMutation.totalCopyNumber ?? '—'} / {selectedMutation.minorCopyNumber ?? '—'}
              </dd>
            </div>
            <div>
              <dt>Filters</dt>
              <dd>{selectedMutation.filters?.length ? selectedMutation.filters.join(', ') : 'None'}</dd>
            </div>
            <div>
              <dt>Source record ID</dt>
              <dd>
                <code>{selectedMutation.sourceRecordId || '—'}</code>
              </dd>
            </div>
          </dl>
          {selectedMutation.chromosome && typeof selectedMutation.position === 'number' && (
            <div className="wizard-actions">
              <Link
                onClick={onNavigate}
                to={`${embedded && analysisId ? `/app/analyses/${analysisId}/visualisers/genome` : `/app/profiles/${profileId}/genome`}?locus=chr${selectedMutation.chromosome}:${Math.max(1, selectedMutation.position - 50)}-${selectedMutation.position + 50}`}
                className="button button-outline button-small"
              >
                View in Genome Browser
              </Link>
            </div>
          )}
        </section>
      )}

      <ScientificLimitationNote title="Research exploration">
        Variants are ordered by persisted ordinal position. Syntactic normalization does not represent reference-aware
        left alignment or clinical pathogenicity classification.
      </ScientificLimitationNote>
    </div>
  );
}
