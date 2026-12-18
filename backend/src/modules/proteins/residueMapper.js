/**
 * Parse a protein change string (e.g. "p.Y537C", "p.Q1691*", "Y537C")
 * into { refAa, position, altAa }.
 */
export function parseProteinChange(proteinChange) {
  if (typeof proteinChange !== 'string' || !proteinChange.trim()) {
    return null;
  }
  const clean = proteinChange.trim().replace(/^p\./i, '');
  const match = clean.match(/^([A-Za-z])(\d+)([A-Za-z*].*)$/);
  if (!match) return null;

  const position = Number(match[2]);
  if (!Number.isInteger(position) || position < 1) return null;

  return {
    refAa: match[1].toUpperCase(),
    position,
    altAa: match[3],
  };
}

/**
 * Map a mutation onto protein sequence coordinates and functional domains.
 */
export function mapMutationToProtein(mutation, protein) {
  const parsed = parseProteinChange(mutation.proteinChange);
  const residuePosition = parsed?.position ?? (
    Number.isInteger(mutation.proteinPosition) && mutation.proteinPosition >= 1
      ? mutation.proteinPosition
      : null
  );

  if (residuePosition == null) {
    return {
      mutationId: mutation.mutationId,
      proteinChange: mutation.proteinChange ?? null,
      residuePosition: null,
      mappingConfidence: 'unmapped',
      inDomains: [],
    };
  }

  let mappingConfidence = 'medium';
  if (protein?.sequenceLength && residuePosition > protein.sequenceLength) {
    mappingConfidence = 'low';
  } else if (protein?.sequence && parsed?.refAa) {
    const seqAa = protein.sequence[residuePosition - 1];
    if (seqAa && seqAa.toUpperCase() === parsed.refAa) {
      mappingConfidence = 'high';
    } else if (seqAa) {
      mappingConfidence = 'low';
    }
  } else if (protein?.sequenceLength && residuePosition <= protein.sequenceLength) {
    mappingConfidence = 'medium';
  }

  const inDomains = (protein?.domains ?? [])
    .filter((d) => residuePosition >= d.start && residuePosition <= d.end)
    .map((d) => d.name);

  return {
    mutationId: mutation.mutationId,
    proteinChange: mutation.proteinChange ?? null,
    residuePosition,
    mappingConfidence,
    inDomains,
  };
}
