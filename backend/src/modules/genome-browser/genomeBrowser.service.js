const BUILD_TO_ASSEMBLY = {
  GRCh38: 'hg38',
  GRCh37: 'hg19',
};

const IMPACT_SEVERITY = {
  HIGH: { score: 0.95, color: '#dc2626' },
  MODERATE: { score: 0.72, color: '#f59e0b' },
  LOW: { score: 0.35, color: '#3b82f6' },
  MODIFIER: { score: 0.2, color: '#64748b' },
};

function toUcscChrom(chromosome) {
  const raw = String(chromosome ?? '').trim();
  const stripped = raw.replace(/^chr/i, '');
  if (stripped.toUpperCase() === 'MT') return 'chrM';
  return `chr${stripped}`;
}

export function buildGenomeBrowserTracks({
  sampleId,
  genomeBuild = 'GRCh38',
  annotatedMutations = [],
}) {
  if (!sampleId) {
    const err = new Error('sampleId is required');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const genomeAssembly = BUILD_TO_ASSEMBLY[genomeBuild];
  if (!genomeAssembly) {
    const err = new Error(`Unsupported genomeBuild "${genomeBuild}". Expected GRCh38 or GRCh37.`);
    err.status = 400;
    err.code = 'UNSUPPORTED_INPUT';
    throw err;
  }

  const features = annotatedMutations.map((mut) => {
    const chr = toUcscChrom(mut.chromosome);
    const pos = Number(mut.position);
    const refLen = String(mut.referenceAllele ?? 'A').length;
    const start = Math.max(0, pos - 1);
    const end = start + Math.max(1, refLen);
    const sev = IMPACT_SEVERITY[mut.impact] ?? null;

    const label = mut.gene
      ? `${mut.gene}${mut.proteinChange ? ` ${mut.proteinChange}` : ''}`
      : mut.mutationId;

    return {
      chr,
      start,
      end,
      name: label,
      mutationId: mut.mutationId,
      gene: mut.gene ?? null,
      referenceAllele: mut.referenceAllele ?? null,
      alternateAllele: mut.alternateAllele ?? null,
      consequence: mut.consequence ?? null,
      vaf: mut.vaf ?? null,
      severityScore: sev ? sev.score : null,
      color: sev ? sev.color : '#64748b',
    };
  });

  // Pick default locus centered on highest-severity variant, or chr1:1-100000
  let defaultLocus = 'chr1:1-100000';
  if (features.length > 0) {
    const top = [...features].sort((a, b) => (b.severityScore ?? 0) - (a.severityScore ?? 0))[0];
    const pad = 500;
    defaultLocus = `${top.chr}:${Math.max(1, top.start - pad)}-${top.end + pad}`;
  }

  return {
    contractVersion: '1.0.0',
    sampleId,
    genomeBuild,
    genomeAssembly,
    defaultLocus,
    tracks: [
      {
        name: 'Somatic Variants (MED-03)',
        type: 'variant',
        format: 'json',
        displayMode: 'EXPANDED',
        features,
      },
    ],
  };
}
