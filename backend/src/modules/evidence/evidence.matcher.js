const aminoAcids = {
  Ala: 'A', Arg: 'R', Asn: 'N', Asp: 'D', Cys: 'C', Gln: 'Q', Glu: 'E', Gly: 'G',
  His: 'H', Ile: 'I', Leu: 'L', Lys: 'K', Met: 'M', Phe: 'F', Pro: 'P', Ser: 'S',
  Thr: 'T', Trp: 'W', Tyr: 'Y', Val: 'V', Ter: '*',
};

export function normalizeVariantName(value) {
  if (!value) return '';
  let normalized = value.trim().replace(/^p\./i, '');
  // Only convert well-defined protein substitutions; do not guess indel/fusion equivalence.
  normalized = normalized.replace(/^([A-Z][a-z]{2})(\d+)([A-Z][a-z]{2}|\*)$/, (_, from, position, to) =>
    aminoAcids[from] && (aminoAcids[to] || to === '*')
      ? `${aminoAcids[from]}${position}${aminoAcids[to] || '*'}` : _);
  return normalized.toUpperCase();
}

export function selectVariants(variants, mutation) {
  return variants.filter((variant) => {
    if (variant.deprecated || variant.feature?.name?.toUpperCase() !== mutation.gene) return false;
    if (mutation.civicVariantId) return variant.id === mutation.civicVariantId;
    const name = normalizeVariantName(mutation.proteinChange);
    // Use canonical names/aliases, never substring matches (V600 != V600E).
    return [variant.name, ...(variant.variantAliases ?? [])]
      .some((candidate) => normalizeVariantName(candidate) === name);
  });
}

export function matchContext(record, cancerType, mutation, variant) {
  let disease = 'unknown';
  const clean = (value) => value?.trim().toLowerCase();
  if (record.disease && cancerType) {
    const inputId = cancerType.ontologyId?.replace(/^DOID:/i, '');
    const recordId = record.disease.ontologyId?.replace(/^DOID:/i, '');
    if (inputId && recordId) disease = inputId === recordId ? 'exact_id' : 'different_context';
    else if (cancerType.name) {
      disease = [record.disease.name, record.disease.displayName, ...record.disease.aliases]
        .some((name) => clean(name) === clean(cancerType.name)) ? 'exact_name' : 'different_context';
    }
  }
  const profile = record.molecularProfile;
  const single = !profile.isComplex && profile.variants.length === 1 && profile.variants[0].id === variant.id;
  const reasons = [];
  if (!single) reasons.push('Complex molecular profile requirements have not been evaluated; component presence alone is insufficient.');
  if (disease === 'different_context') reasons.push('Evidence comes from a different disease context; no cross-cancer applicability is inferred.');
  if (disease === 'unknown') reasons.push('Disease context could not be matched.');
  if (record.publication?.retracted) reasons.push('The source publication is marked retracted.');
  if (record.variantOrigin && record.variantOrigin !== 'SOMATIC') {
    reasons.push('Evidence is not explicitly labelled somatic; applicability requires review.');
  }
  return {
    variant: mutation.civicVariantId ? 'explicit_civic_id' : 'exact_name', disease,
    molecularProfile: single ? 'single_variant' : 'complex_requires_evaluation',
    // This is a context match, never an efficacy/probability estimate.
    directlyApplicable: single && ['exact_id', 'exact_name'].includes(disease)
      && !record.publication?.retracted && record.variantOrigin === 'SOMATIC',
    reasons,
  };
}
