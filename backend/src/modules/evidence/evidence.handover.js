// Conservative projection to the frozen shared ClinicalEvidence contract.
// Other disease contexts and unresolved profiles remain in the detailed results.
export function clinicalEvidenceHandover(results) {
  const records = new Map();
  for (const result of results) {
    for (const item of result.evidence) {
      if (!item.match.directlyApplicable) continue;
      const previous = records.get(item.id);
      if (previous) {
        if (!previous.molecularProfile.mutationIds.includes(result.mutationId)) {
          previous.molecularProfile.mutationIds.push(result.mutationId);
        }
        continue;
      }
      records.set(item.id, {
        schemaVersion: '1.0.0', evidenceId: `civic:evidence:${item.id}`,
        sourceDatabase: 'CIViC', sourceRecordId: String(item.id), sourceUrl: item.url,
        molecularProfile: { mutationIds: [result.mutationId], description: item.molecularProfile.name },
        cancerType: item.disease?.name ?? null,
        therapyIds: item.therapies.map((therapy) => `civic:therapy:${therapy.id}`),
        evidenceType: item.evidenceType, evidenceDirection: item.evidenceDirection,
        originalEvidenceLevel: item.evidenceLevel,
        publicationIds: [item.publication.pmid ? `PMID:${item.publication.pmid}` : `civic:source:${item.publication.id}`],
        summary: item.description, retrievedAt: result.retrieval.retrievedAt, datasetVersion: null,
      });
    }
  }
  return [...records.values()];
}
