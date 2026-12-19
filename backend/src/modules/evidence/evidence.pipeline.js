import { annotateMutationProfile } from '../annotations/annotations.service.js';
import { EvidenceRepository } from './evidence.repository.js';
import { createEvidenceService } from './evidence.service.js';
import { profileService } from '../profiles/profiles.service.js';
import { caseService } from '../cases/cases.service.js';
import { assertInput } from '../profiles/persistence.errors.js';
import { buildEvidenceGraph } from './evidence.graph.js';
import { clinicalEvidenceHandover } from './evidence.handover.js';

const NON_CODING_CONSEQUENCES = new Set([
  'intron', 'igr', 'intergenic', '3\'utr', '5\'utr', '3\'flank', '5\'flank',
  'rna', 'silent', 'synonymous_variant', 'intron_variant', 'intergenic_variant',
  '3_prime_utr_variant', '5_prime_utr_variant',
]);
const isExplicitlyNonCoding = mutation =>
  Boolean(mutation.gene) &&
  Boolean(mutation.consequence) &&
  NON_CODING_CONSEQUENCES.has(String(mutation.consequence).trim().toLowerCase());

// Adapter between Pallav's immutable canonical profiles, Vedansh's annotation service,
// and the strict clinical evidence lookup contract. Never writes invented annotations.
export function createClinicalPipeline(models, { annotate = annotateMutationProfile, evidenceService } = {}) {
  let servicePromise;
  const service = () => evidenceService ? Promise.resolve(evidenceService)
    : (servicePromise ??= EvidenceRepository.fromEnvironment().then(createEvidenceService).catch(error => {
      servicePromise = undefined;
      throw error;
    }));
  const abort = signal => signal?.throwIfAborted();
  async function evaluate(profile, { signal } = {}) {
    abort(signal);
    const associatedCase = await caseService(models).getRecord(profile.caseId);
    // Case context is authoritative when supplied; never use metadata from another case.
    const disease = associatedCase.cancerType;
    const results = [], annotationResults = [], unresolved = [];
    for (const sample of profile.sampleMetadata) {
      const mutations = profile.mutations.filter(m => m.sampleId === sample.sampleId);
      const needsAnnotation = mutations.filter(m => (!m.gene || !m.proteinChange) && !isExplicitlyNonCoding(m));
      const annotated = needsAnnotation.length ? await annotate({
        sampleId: sample.sampleId, genomeBuild: sample.genomeBuild, mutations: needsAnnotation,
      },{signal}) : { annotatedMutations: [] };
      abort(signal);
      annotationResults.push({ sampleId: sample.sampleId, ...annotated });
      const byId = new Map(annotated.annotatedMutations.map(m => [m.mutationId, m]));
      const projected = [];
      for (const original of mutations) {
        const enrichment = byId.get(original.mutationId);
        const mutation = { ...original, ...(enrichment ?? {}) };
        if (!mutation.gene) {
          unresolved.push({ mutationId: original.mutationId, sampleId: sample.sampleId, reason: 'MISSING_GENE_ANNOTATION' });
          continue;
        }
        projected.push({
          mutationId: original.mutationId, gene: mutation.gene,
          proteinChange: mutation.proteinChange ?? null, transcriptId: mutation.transcriptId ?? null,
          chromosome: original.chromosome, position: original.position,
          referenceAllele: original.referenceAllele, alternateAllele: original.alternateAllele,
          genomeBuild: original.genomeBuild,
        });
      }
      // Run 50-mutation CIViC lookup chunks with bounded concurrency while preserving mutation order.
      const svc = await service();
      const chunks = [];
      for (let offset = 0; offset < projected.length; offset += 50) {
        chunks.push(projected.slice(offset, offset + 50));
      }
      const chunkResults = new Array(chunks.length);
      let chunkIdx = 0;
      await Promise.all(
        Array.from({ length: Math.min(2, chunks.length) }, async () => {
          while (chunkIdx < chunks.length) {
            abort(signal);
            const i = chunkIdx++;
            const response = await svc.lookup({
              sampleId: sample.sampleId,
              cancerType: disease || sample.cancerType ? { name: disease || sample.cancerType } : null,
              mutations: chunks[i],
            }, { signal });
            chunkResults[i] = response.results;
          }
        })
      );
      for (const batchResults of chunkResults) {
        for (const result of batchResults ?? []) {
          const enrichment = byId.get(result.mutationId);
          if (result.status === 'insufficient_annotation' && enrichment?.annotationSource && enrichment.annotationSource !== 'fallback_input') {
            result.warnings.push(`Ensembl annotated this variant as ${enrichment.consequence ?? 'a variant without a protein change'}. No protein change was returned. Check the file coordinates and genome build; noncoding variants cannot be matched by this protein-based lookup.`);
          }
          results.push(result);
        }
      }
    }
    abort(signal);
    const generatedAt = new Date().toISOString();
    const unavailable = results.filter(r => ['provider_unavailable', 'snapshot_miss'].includes(r.status)).length;
    const insufficient = results.filter(r => r.status === 'insufficient_annotation').length + unresolved.length;
    const total = results.length + unresolved.length;
    return {
      schemaVersion: '1.0.0', caseId: profile.caseId, profileId: profile.profileId,
      cancerType: disease ?? null, generatedAt,
      status: total === 0 || unavailable + insufficient === total ? 'unavailable'
        : unavailable || insufficient ? 'partial' : 'complete',
      mutationCount: profile.mutations.length, unresolved, results, annotationResults,
      clinicalEvidence: clinicalEvidenceHandover(results), graph: buildEvidenceGraph(results, generatedAt),
    };
  }
  return {
    evaluate,
    async lookupProfile(profileId, options = {}) {
      const profile = await profileService(models).getCanonicalMutationProfile(profileId);
      assertInput(profile.mutations.length > 0, 'Profile contains no mutations', 400, 'VALIDATION_ERROR');
      return evaluate(profile, options);
    },
  };
}
