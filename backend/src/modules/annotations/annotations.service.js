import { EnsemblVepClient } from '../../integrations/ensembl/vepClient.js';
import { mapVepRecordToAnnotatedMutation } from './vepMapper.js';

const defaultClient = new EnsemblVepClient();

export async function annotateMutationProfile(profile, { vepClient = defaultClient, signal } = {}) {
  if (!profile || typeof profile !== 'object') {
    const err = new Error('Mutation profile payload is required.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const { sampleId, genomeBuild = 'GRCh38', mutations } = profile;
  if (!sampleId || !Array.isArray(mutations)) {
    const err = new Error('Profile must include sampleId and a mutations array.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const vepResults = await vepClient.annotateMutations(mutations, genomeBuild,{signal});

  const annotatedMutations = mutations.map((mut) => {
    const entry = vepResults.get(mut.mutationId);
    return mapVepRecordToAnnotatedMutation(
      { ...mut, genomeBuild: mut.genomeBuild || genomeBuild },
      entry?.vepRecord ?? null,
      entry?.source ?? 'unavailable'
    );
  });

  const consequenceCounts = {};
  const uniqueGeneSet = new Set();
  let vepAnnotatedCount = 0;
  let fallbackCount = 0;

  for (const item of annotatedMutations) {
    if (item.annotationSource === 'fallback_input') {
      fallbackCount += 1;
    } else {
      vepAnnotatedCount += 1;
    }
    if (item.gene) uniqueGeneSet.add(item.gene);
    if (item.consequence) {
      consequenceCounts[item.consequence] = (consequenceCounts[item.consequence] ?? 0) + 1;
    }
  }

  return {
    contractVersion: '1.0.0',
    sampleId,
    genomeBuild,
    annotatedAt: new Date().toISOString(),
    annotatedMutations,
    summary: {
      totalMutations: annotatedMutations.length,
      vepAnnotatedCount,
      fallbackCount,
      uniqueGenes: uniqueGeneSet.size,
      consequenceCounts,
    },
  };
}
