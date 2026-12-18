import { CivicError } from '../../integrations/civic/civic.client.js';
import { lookupRequestSchema, lookupResponseSchema } from './evidence.schema.js';
import { matchContext } from './evidence.matcher.js';
import { buildEvidenceGraph } from './evidence.graph.js';
import { clinicalEvidenceHandover } from './evidence.handover.js';

export function createEvidenceService(repository) {
  return {
    async lookup(input,{signal}={}) {
      const request = lookupRequestSchema.parse(input);
      const results = [];
      for (const mutation of request.mutations) {
        const result = {
          mutationId: mutation.mutationId, gene: mutation.gene,
          status: 'insufficient_annotation', variant: null, candidates: [],
          evidence: [], assertions: [], retrieval: null, warnings: [],
        };
        if (!mutation.proteinChange && !mutation.civicVariantId) {
          result.warnings.push('Supply an annotated protein change or a verified CIViC variant ID. Coordinate-only resolution is not implemented.');
          results.push(result);
          continue;
        }
        try {
          const resolved = await repository.resolve(mutation,{signal});
          if (resolved.kind !== 'resolved') {
            result.status = resolved.kind;
            result.candidates = resolved.candidates.map(({ id, name, link, url }) => ({
              id, name, url: url || new URL(link, 'https://civicdb.org').href,
            }));
            if (resolved.kind === 'snapshot_miss') {
              result.warnings.push('This variant is not covered by the configured snapshot; this is not a negative evidence finding.');
            }
          } else {
            const { bundle, mode } = resolved;
            result.variant = bundle.variant;
            result.retrieval = { mode, retrievedAt: bundle.retrievedAt };
            const annotate = (record) => ({
              ...record, match: matchContext(record, request.cancerType, mutation, bundle.variant),
            });
            result.evidence = bundle.evidence.map(annotate);
            result.assertions = bundle.assertions.map(annotate);
            const records = [...result.evidence, ...result.assertions];
            result.status = !records.length ? 'no_matching_evidence'
              : records.some((record) => record.match.directlyApplicable) ? 'matched' : 'context_only';
            if (mode === 'snapshot_fallback') result.warnings.push(`Live lookup failed (${resolved.warning}); using a dated reference snapshot.`);
            if (!mutation.civicVariantId) result.warnings.push('Variant matched by name/alias; genomic coordinates and transcript equivalence were not independently verified.');
            result.warnings.push('Evidence associations are not patient-response probabilities or treatment recommendations.');
          }
        } catch (error) {
          signal?.throwIfAborted();
          if (!(error instanceof CivicError)) throw error;
          result.status = 'provider_unavailable';
          result.errorCode = error.code;
          result.warnings.push(error.message);
        }
        results.push(result);
      }
      const unavailable = results.filter((result) => ['provider_unavailable', 'snapshot_miss'].includes(result.status)).length;
      const generatedAt = new Date().toISOString();
      return lookupResponseSchema.parse({
        schemaVersion: '1.0.0', source: 'CIViC', sampleId: request.sampleId ?? null,
        generatedAt,
        status: unavailable === results.length ? 'unavailable' : unavailable ? 'partial' : 'complete',
        results, clinicalEvidence: clinicalEvidenceHandover(results), graph: buildEvidenceGraph(results, generatedAt),
      });
    },
  };
}
