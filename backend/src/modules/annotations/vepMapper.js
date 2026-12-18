const IMPACT_RANK = {
  HIGH: 4,
  MODERATE: 3,
  LOW: 2,
  MODIFIER: 1,
};

const AA_THREE_TO_ONE = {
  Ala: 'A', Arg: 'R', Asn: 'N', Asp: 'D', Cys: 'C',
  Gln: 'Q', Glu: 'E', Gly: 'G', His: 'H', Ile: 'I',
  Leu: 'L', Lys: 'K', Met: 'M', Phe: 'F', Pro: 'P',
  Ser: 'S', Thr: 'T', Trp: 'W', Tyr: 'Y', Val: 'V',
  Ter: '*', Sec: 'U',
};

/**
 * Select the primary transcript consequence:
 * canonical protein-coding > canonical > highest impact > first entry.
 */
export function selectPrimaryTranscript(transcriptConsequences = []) {
  if (!Array.isArray(transcriptConsequences) || transcriptConsequences.length === 0) {
    return null;
  }

  return [...transcriptConsequences].sort((a, b) => {
    const canonDiff = (b.canonical ?? 0) - (a.canonical ?? 0);
    if (canonDiff !== 0) return canonDiff;

    const codingA = a.biotype === 'protein_coding' ? 1 : 0;
    const codingB = b.biotype === 'protein_coding' ? 1 : 0;
    if (codingB !== codingA) return codingB - codingA;

    const impA = IMPACT_RANK[a.impact] ?? 0;
    const impB = IMPACT_RANK[b.impact] ?? 0;
    return impB - impA;
  })[0];
}

/**
 * Derive short protein notation (e.g. p.R258H, p.Q1691*) from HGVSp or aminoAcids+proteinPosition.
 */
export function formatShortProteinChange(tc) {
  if (!tc) return null;

  if (typeof tc.hgvsp === 'string' && tc.hgvsp.includes(':p.')) {
    const rawP = tc.hgvsp.split(':p.')[1];
    const match = rawP.match(/^([A-Z][a-z]{2})(\d+)([A-Z][a-z]{2}|\*)$/);
    if (match) {
      const ref1 = AA_THREE_TO_ONE[match[1]];
      const alt1 = match[3] === '*' ? '*' : AA_THREE_TO_ONE[match[3]];
      if (ref1 && alt1) {
        return `p.${ref1}${match[2]}${alt1}`;
      }
    }
    return `p.${rawP}`;
  }

  if (typeof tc.amino_acids === 'string' && tc.protein_start != null) {
    const [refAa, altAa] = tc.amino_acids.split('/');
    if (refAa && altAa) {
      return `p.${refAa}${tc.protein_start}${altAa}`;
    }
  }

  return null;
}

export function mapVepRecordToAnnotatedMutation(mutation, vepRecord, source = 'ensembl_vep') {
  if (!vepRecord) {
    return buildFallbackAnnotation(mutation);
  }

  const tc = selectPrimaryTranscript(vepRecord.transcript_consequences);
  const terms = Array.isArray(tc?.consequence_terms) ? tc.consequence_terms : [];
  const consequence = tc?.consequence_terms?.[0] ?? vepRecord.most_severe_consequence ?? mutation.consequence ?? null;

  const affectedDomains = Array.isArray(tc?.domains)
    ? tc.domains
        .filter((d) => d?.db && d?.name)
        .map((d) => ({
          db: String(d.db),
          id: String(d.name),
          name: d.description ?? null,
        }))
    : [];

  const sift =
    tc?.sift_prediction != null && tc?.sift_score != null
      ? { prediction: String(tc.sift_prediction), score: Number(tc.sift_score) }
      : null;

  const polyphen =
    tc?.polyphen_prediction != null && tc?.polyphen_score != null
      ? { prediction: String(tc.polyphen_prediction), score: Number(tc.polyphen_score) }
      : null;

  return {
    mutationId: mutation.mutationId,
    gene: tc?.gene_symbol ?? mutation.gene ?? null,
    geneId: tc?.gene_id ?? null,
    chromosome: String(mutation.chromosome),
    position: Number(mutation.position),
    referenceAllele: String(mutation.referenceAllele),
    alternateAllele: String(mutation.alternateAllele),
    genomeBuild: mutation.genomeBuild || 'GRCh38',
    consequence,
    allConsequences: terms.length > 0 ? terms : consequence ? [consequence] : [],
    impact: tc?.impact ?? null,
    transcriptId: tc?.transcript_id ?? null,
    biotype: tc?.biotype ?? null,
    exon: tc?.exon ?? null,
    hgvsc: tc?.hgvsc ?? null,
    hgvsp: tc?.hgvsp ?? null,
    proteinChange: formatShortProteinChange(tc) ?? mutation.proteinChange ?? null,
    proteinPosition: tc?.protein_start != null ? Number(tc.protein_start) : null,
    aminoAcids: tc?.amino_acids ?? null,
    codons: tc?.codons ?? null,
    affectedDomains,
    sift,
    polyphen,
    annotationSource: source === 'cache' ? 'cache' : 'ensembl_vep',
  };
}

/**
 * Fallback annotation when VEP is unreachable or returns no transcript hit.
 * Never fabricates biological fields; unknown fields remain null.
 */
export function buildFallbackAnnotation(mutation) {
  return {
    mutationId: mutation.mutationId,
    gene: mutation.gene ?? null,
    geneId: null,
    chromosome: String(mutation.chromosome),
    position: Number(mutation.position),
    referenceAllele: String(mutation.referenceAllele),
    alternateAllele: String(mutation.alternateAllele),
    genomeBuild: mutation.genomeBuild || 'GRCh38',
    consequence: mutation.consequence ?? null,
    allConsequences: mutation.consequence ? [mutation.consequence] : [],
    impact: null,
    transcriptId: null,
    biotype: null,
    exon: null,
    hgvsc: null,
    hgvsp: null,
    proteinChange: mutation.proteinChange ?? null,
    proteinPosition: null,
    aminoAcids: null,
    codons: null,
    affectedDomains: [],
    sift: null,
    polyphen: null,
    annotationSource: 'fallback_input',
  };
}
