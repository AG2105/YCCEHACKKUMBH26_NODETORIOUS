import { z } from 'zod';

const text = z.string().trim().min(1).max(200);
export const mutationSchema = z.object({
  mutationId: text,
  gene: text.regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/).transform((value) => value.toUpperCase()),
  proteinChange: text.nullable().optional(),
  transcriptId: text.nullable().optional(),
  civicVariantId: z.number().int().positive().max(2147483647).optional(),
  chromosome: text.nullable().optional(),
  position: z.number().int().positive().nullable().optional(),
  referenceAllele: text.nullable().optional(),
  alternateAllele: text.nullable().optional(),
  genomeBuild: text.nullable().optional(),
}).strict();

export const lookupRequestSchema = z.object({
  sampleId: text.optional(),
  cancerType: z.object({
    name: text.nullable().optional(),
    ontologyId: text.regex(/^(DOID:)?\d+$/i).nullable().optional(),
  }).strict().nullable().optional(),
  mutations: z.array(mutationSchema).min(1).max(50),
}).strict().superRefine((request, context) => {
  const ids = request.mutations.map((mutation) => mutation.mutationId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: 'custom', path: ['mutations'], message: 'mutationId values must be unique.' });
  }
});

const nullableText = z.string().nullable();
const diseaseSchema = z.object({
  id: z.number(), name: z.string(), displayName: nullableText,
  ontologyId: nullableText, aliases: z.array(z.string()),
}).nullable();
const therapySchema = z.object({
  id: z.number(), name: z.string(), ncitId: nullableText, aliases: z.array(z.string()),
});
const profileSchema = z.object({
  id: z.number(), name: z.string(), url: z.string().url(), isComplex: z.boolean(),
  variants: z.array(z.object({ id: z.number(), name: z.string() })).min(1),
});
const contextShape = {
  id: z.number(), url: z.string().url(), status: z.literal('ACCEPTED'),
  significance: nullableText, variantOrigin: nullableText,
  therapyInteractionType: nullableText, disease: diseaseSchema,
  therapies: z.array(therapySchema), molecularProfile: profileSchema,
};
export const evidenceItemSchema = z.object({
  ...contextShape,
  evidenceType: nullableText, evidenceLevel: nullableText,
  evidenceDirection: nullableText, evidenceRating: z.number().nullable(),
  description: nullableText,
  publication: z.object({
    id: z.number(), title: nullableText, sourceType: nullableText,
    citationId: nullableText, pmid: nullableText, pmcId: nullableText,
    ascoAbstractId: nullableText, url: z.string().url(), civicUrl: z.string().url(),
    year: z.number().nullable(), retracted: z.boolean().nullable(),
  }),
});
export const assertionSchema = z.object({
  ...contextShape,
  assertionType: nullableText, assertionDirection: nullableText, ampLevel: nullableText,
  summary: nullableText, description: nullableText,
  evidenceIds: z.array(z.number()),
});
export const providerBundleSchema = z.object({
  variant: z.object({
    id: z.number().int().positive(), gene: z.string(), name: z.string(),
    url: z.string().url(), aliases: z.array(z.string()), hgvsDescriptions: z.array(z.string()),
  }),
  evidence: z.array(evidenceItemSchema), assertions: z.array(assertionSchema),
  retrievedAt: z.string().datetime(),
});

// Patient context is deliberately excluded from stored reference bundles.
export const snapshotSchema = z.object({
  schemaVersion: z.literal('1.0.0'), source: z.literal('CIViC'),
  createdAt: z.string().datetime(), bundles: z.array(providerBundleSchema),
});

const matchSchema = z.object({
  variant: z.enum(['exact_name', 'explicit_civic_id']),
  disease: z.enum(['exact_id', 'exact_name', 'different_context', 'unknown']),
  molecularProfile: z.enum(['single_variant', 'complex_requires_evaluation']),
  directlyApplicable: z.boolean(), reasons: z.array(z.string()),
});
export const clinicalEvidenceSchema = z.object({
  schemaVersion: z.literal('1.0.0'), evidenceId: z.string(), sourceDatabase: z.literal('CIViC'),
  sourceRecordId: z.string(), sourceUrl: z.string().url(),
  molecularProfile: z.object({ mutationIds: z.array(z.string()), description: nullableText }),
  cancerType: nullableText, therapyIds: z.array(z.string()), evidenceType: z.string(),
  evidenceDirection: z.string(), originalEvidenceLevel: nullableText,
  publicationIds: z.array(z.string()), summary: z.string(), retrievedAt: z.string().datetime(),
  datasetVersion: z.literal(null),
});
const provenanceSchema = z.object({
  schemaVersion: z.literal('1.0.0'), softwareVersion: nullableText, notes: z.array(z.string()),
  sources: z.array(z.object({
    database: z.string(), recordId: nullableText, url: z.string().url().nullable(),
    datasetVersion: nullableText, retrievedAt: z.string().datetime(),
  })),
});
export const lookupResponseSchema = z.object({
  schemaVersion: z.literal('1.0.0'), source: z.literal('CIViC'),
  sampleId: z.string().nullable(), generatedAt: z.string().datetime(),
  status: z.enum(['complete', 'partial', 'unavailable']),
  results: z.array(z.object({
    mutationId: z.string(), gene: z.string(),
    status: z.enum(['matched', 'context_only', 'no_matching_evidence', 'variant_not_found',
      'ambiguous_variant', 'insufficient_annotation', 'provider_unavailable', 'snapshot_miss']),
    variant: providerBundleSchema.shape.variant.nullable(),
    candidates: z.array(z.object({ id: z.number(), name: z.string(), url: z.string().url() })),
    evidence: z.array(evidenceItemSchema.extend({ match: matchSchema })),
    assertions: z.array(assertionSchema.extend({ match: matchSchema })),
    retrieval: z.object({
      mode: z.enum(['live', 'memory_cache', 'snapshot', 'snapshot_fallback']),
      retrievedAt: z.string().datetime(),
    }).nullable(),
    warnings: z.array(z.string()), errorCode: z.string().optional(),
  })),
  clinicalEvidence: z.array(clinicalEvidenceSchema),
  graph: z.object({
    schemaVersion: z.literal('1.0.0'),
    nodes: z.array(z.object({ id: z.string(), type: z.string(), label: z.string() })),
    edges: z.array(z.object({ id: z.string(), source: z.string(), target: z.string(), relationship: z.string() })),
    metadata: z.object({ graphId: z.string(), version: z.string(), description: z.string(), provenance: provenanceSchema }),
  }),
});
