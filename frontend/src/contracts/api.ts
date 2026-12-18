import { z } from 'zod';

export const UserSchema = z
  .object({
    id: z.string().optional(),
    userId: z.string().optional(),
    email: z.string().email(),
    name: z.string(),
    provider: z.string().optional(),
    role: z.enum(['patient', 'doctor']).optional(),
    avatarUrl: z.string().nullable().optional(),
  })
  .passthrough();

export const AuthResponseSchema = z
  .object({
    user: UserSchema,
    token: z.string().min(1),
  })
  .passthrough();

export const AuthMeSchema = z
  .object({
    user: UserSchema,
  })
  .passthrough();

export const PaginationSchema = z
  .object({
    total: z.number().int().nonnegative(),
    page: z.number().int().positive().optional(),
    limit: z.number().int().positive().optional(),
  })
  .passthrough();

export const ResearchCaseSchema = z
  .object({
    caseId: z.string(),
    displayLabel: z.string(),
    cancerType: z.string().nullable().optional(),
    researchNotes: z.string().nullable().optional(),
    status: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string().optional(),
    profileCount: z.number().int().nonnegative().optional(),
  })
  .passthrough();

export const CasesListSchema = z
  .object({
    items: z.array(ResearchCaseSchema),
    pagination: PaginationSchema,
  })
  .passthrough();

export const MutationProfileSchema = z
  .object({
    profileId: z.string(),
    caseId: z.string().optional(),
    mutationCount: z.number().int().nonnegative(),
    genomeBuild: z.string().optional(),
    createdAt: z.string(),
    status: z.string().optional(),
    sampleMetadata: z.array(z.record(z.string(), z.unknown())).optional(),
    sourceFiles: z.array(z.record(z.string(), z.unknown())).optional(),
    validationWarnings: z.array(z.unknown()).optional(),
  })
  .passthrough();

export const ProfilesListSchema = z
  .object({
    items: z.array(MutationProfileSchema),
    pagination: PaginationSchema,
  })
  .passthrough();

export const ProfileUploadResponseSchema = z
  .object({
    profile: MutationProfileSchema,
    duplicate: z.boolean().optional(),
  })
  .passthrough();

export const ModuleDescriptorSchema = z
  .object({
    id: z.string(),
    owner: z.string().optional(),
    moduleVersion: z.string().optional(),
    description: z.string().optional(),
    mandatory: z.boolean().optional(),
    hardDependencies: z.array(z.string()).optional(),
    optionalDependencies: z.array(z.string()).optional(),
    available: z.boolean(),
    parameterSchemaDefined: z.boolean().optional(),
    readinessDefined: z.boolean().optional(),
  })
  .passthrough();

export const CapabilitiesSchema = z
  .object({
    schemaVersion: z.string(),
    researchOnly: z.boolean(),
    modules: z.array(ModuleDescriptorSchema),
    unavailable: z.record(z.string(), z.string()),
    signatureGate: z.string().optional(),
  })
  .passthrough();

export const AnalysisSlotSchema = z
  .object({
    moduleId: z.string(),
    moduleVersion: z.string().optional(),
    status: z.string(),
    skipReason: z.string().nullable().optional(),
    errors: z.array(z.record(z.string(), z.unknown())).optional(),
    warnings: z.array(z.record(z.string(), z.unknown())).optional(),
    artifactId: z.string().nullable().optional(),
    reusedFrom: z.string().nullable().optional(),
  })
  .passthrough();

export const AnalysisRunSchema = z
  .object({
    analysisId: z.string(),
    profileId: z.string().optional(),
    caseId: z.string().optional(),
    status: z.string(),
    progress: z.number().optional(),
    successfulCoverage: z.number().optional(),
    slots: z.array(AnalysisSlotSchema).optional(),
    modules: z.array(AnalysisSlotSchema).optional(),
    requiresRecovery: z.boolean().optional(),
    createdAt: z.string().optional(),
    startedAt: z.string().nullable().optional(),
    completedAt: z.string().nullable().optional(),
  })
  .passthrough();

export const AnalysesListSchema = z
  .object({
    items: z.array(AnalysisRunSchema),
    pagination: PaginationSchema,
  })
  .passthrough();

export const AnalysisSummarySchema = z
  .object({
    schemaVersion: z.string(),
    analysisId: z.string(),
    profileId: z.string(),
    status: z.string(),
    progress: z.number().optional(),
    successfulCoverage: z.number().optional(),
    mutationOverview: z
      .object({
        mutationCount: z.number().int().nonnegative(),
        sampleCount: z.number().int().nonnegative(),
      })
      .passthrough()
      .optional(),
    modules: z.array(z.record(z.string(), z.unknown())),
    capabilities: z.array(z.record(z.string(), z.unknown())).optional(),
    researchOnly: z.boolean(),
  })
  .passthrough();

export type User = z.infer<typeof UserSchema>;
export type ResearchCase = z.infer<typeof ResearchCaseSchema>;
export type MutationProfile = z.infer<typeof MutationProfileSchema>;
export type ModuleDescriptor = z.infer<typeof ModuleDescriptorSchema>;
export type Capabilities = z.infer<typeof CapabilitiesSchema>;
export type AnalysisRun = z.infer<typeof AnalysisRunSchema>;
export type AnalysisSummary = z.infer<typeof AnalysisSummarySchema>;

export const IngestionDiagnosticSchema = z
  .object({
    line: z.number().optional(),
    message: z.string(),
  })
  .passthrough();

export const IngestionInspectSchema = z
  .object({
    format: z.string(),
    sha256: z.string(),
    sampleIds: z.array(z.string()),
    availableFields: z.array(z.string()),
    genomeBuildDeclarations: z.array(z.string()),
    sourceRows: z.number().int().nonnegative(),
    diagnostics: z.array(IngestionDiagnosticSchema),
    processingOptions: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const NormalizedMutationSchema = z
  .object({
    mutationId: z.string(),
    gene: z.string().nullable().optional(),
    chromosome: z.string().nullable().optional(),
    position: z.number().nullable().optional(),
    referenceAllele: z.string().nullable().optional(),
    alternateAllele: z.string().nullable().optional(),
    variantType: z.string().nullable().optional(),
    proteinChange: z.string().nullable().optional(),
    vaf: z.number().nullable().optional(),
    totalCopyNumber: z.number().nullable().optional(),
    minorCopyNumber: z.number().nullable().optional(),
  })
  .passthrough();

export const IngestionNormalizeSchema = z
  .object({
    profile: MutationProfileSchema.extend({
      mutationCount: z.number().int().nonnegative().optional(),
      createdAt: z.string().optional(),
      mutations: z.array(NormalizedMutationSchema).optional(),
      copyNumberSegments: z.array(z.record(z.string(), z.unknown())).optional(),
    }),
    quality: z.record(z.string(), z.unknown()),
    readiness: z.record(z.string(), z.unknown()),
    provenance: z.array(z.record(z.string(), z.unknown())),
    missingColumns: z.array(z.string()).optional(),
    warnings: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough();

export const ProfileQualitySchema = z.record(z.string(), z.unknown());

export const ProfileReadinessSchema = z.record(
  z.string(),
  z
    .object({
      status: z.string().optional(),
      missingPrerequisites: z.array(z.string()).optional(),
    })
    .passthrough(),
);

export const ProfileProvenanceSchema = z
  .object({
    items: z.array(
      z
        .object({
          chunk: z.number().int().nonnegative().optional(),
          records: z.array(z.record(z.string(), z.unknown())),
        })
        .passthrough(),
    ),
    pagination: PaginationSchema,
  })
  .passthrough();

export type IngestionInspect = z.infer<typeof IngestionInspectSchema>;
export type NormalizedMutation = z.infer<typeof NormalizedMutationSchema>;
export type IngestionNormalize = z.infer<typeof IngestionNormalizeSchema>;

export const MutationsListSchema = z
  .object({
    items: z.array(NormalizedMutationSchema),
    pagination: PaginationSchema,
  })
  .passthrough();

export const CopyNumberSegmentSchema = z
  .object({
    sampleId: z.string().optional(),
    chromosome: z.string(),
    startPosition: z.number().int(),
    endPosition: z.number().int(),
    totalCopyNumber: z.number().nullable().optional(),
    minorCopyNumber: z.number().nullable().optional(),
    majorCopyNumber: z.number().nullable().optional(),
    genomeBuild: z.string().optional(),
  })
  .passthrough();

export const CopyNumberSegmentsListSchema = z
  .object({
    items: z.array(CopyNumberSegmentSchema),
    pagination: PaginationSchema,
  })
  .passthrough();

export const ModuleResultEnvelopeSchema = z
  .object({
    artifactId: z.string().nullable().optional(),
    reusedFrom: z.string().nullable().optional(),
    result: z
      .object({
        schemaVersion: z.string().optional(),
        analysisId: z.string().optional(),
        module: z.string().optional(),
        moduleVersion: z.string().optional(),
        status: z.string(),
        data: z.unknown(),
        warnings: z.array(z.record(z.string(), z.unknown())).optional(),
        errors: z.array(z.record(z.string(), z.unknown())).optional(),
        provenance: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough(),
  })
  .passthrough();

export const GenomeTrackFeatureSchema = z
  .object({
    chr: z.string(),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    name: z.string(),
    mutationId: z.string().nullable().optional(),
    gene: z.string().nullable().optional(),
    referenceAllele: z.string().nullable().optional(),
    alternateAllele: z.string().nullable().optional(),
    consequence: z.string().nullable().optional(),
    vaf: z.number().nullable().optional(),
    severityScore: z.number().nullable().optional(),
    color: z.string().nullable().optional(),
  })
  .passthrough();

export const SampleGenomeTracksSchema = z
  .object({
    contractVersion: z.string(),
    sampleId: z.string(),
    genomeBuild: z.string().optional(),
    genomeAssembly: z.enum(['hg38', 'hg19']),
    defaultLocus: z.string(),
    tracks: z.array(
      z
        .object({
          name: z.string(),
          type: z.string(),
          format: z.string(),
          displayMode: z.string().optional(),
          features: z.array(GenomeTrackFeatureSchema),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export const GenomeBrowserResponseSchema = z
  .object({
    tracks: z.array(SampleGenomeTracksSchema),
    warnings: z.array(z.string()).optional(),
  })
  .passthrough();

export const ProteinIntelligenceSchema = z
  .object({
    availability: z.record(z.string(), z.string()).optional(),
    structureInterpretation: z.string().optional(),
    contractVersion: z.string(),
    geneSymbol: z.string(),
    uniprotAccession: z.string().nullable(),
    proteinName: z.string().nullable(),
    sequenceLength: z.number().int().nullable(),
    sequence: z.string().nullable(),
    domains: z.array(z.record(z.string(), z.unknown())),
    mappedMutations: z.array(z.record(z.string(), z.unknown())),
    structures: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

export const ProteinsResponseSchema = z
  .object({
    contractVersion: z.string(),
    geneCount: z.number().int().nonnegative(),
    proteins: z.array(ProteinIntelligenceSchema),
  })
  .passthrough();

export const AssistantCitationSchema = z
  .object({
    index: z.number().int().positive(),
    chunkId: z.string(),
    category: z.string(),
    title: z.string(),
    score: z.number().optional(),
    matchedTerms: z.array(z.string()).optional(),
    snippet: z.string(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const AssistantContextSummarySchema = z
  .object({
    caseId: z.string(),
    displayLabel: z.string(),
    cancerType: z.string().nullable().optional(),
    status: z.string().optional(),
    profileId: z.string().nullable().optional(),
    genomeBuild: z.string().nullable().optional(),
    mutationCount: z.number().int().nonnegative(),
    analysisId: z.string().nullable().optional(),
    analysisStatus: z.string().nullable().optional(),
    completedModules: z.array(z.string()),
    failedModules: z.array(z.string()).optional(),
    totalIndexedChunks: z.number().int().nonnegative(),
    categoryCounts: z.record(z.string(), z.number()).optional(),
  })
  .passthrough();

export const AssistantContextResponseSchema = z
  .object({
    summary: AssistantContextSummarySchema,
    suggestedPrompts: z.array(z.string()),
    indexedChunksPreview: z.array(
      z.object({
        chunkId: z.string(),
        category: z.string(),
        title: z.string(),
      })
    ),
  })
  .passthrough();

export const AssistantMessageSchema = z
  .object({
    messageId: z.string(),
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    analysisId: z.string().nullable().optional(),
    citations: z.array(AssistantCitationSchema).optional(),
    retrievedChunksCount: z.number().optional(),
    totalIndexedChunks: z.number().optional(),
    responderMode: z.string().nullable().optional(),
    suggestedFollowUps: z.array(z.string()).optional(),
    createdAt: z.string().optional(),
  })
  .passthrough();

export const AssistantHistoryResponseSchema = z
  .object({
    caseId: z.string(),
    messages: z.array(AssistantMessageSchema),
  })
  .passthrough();

export const AssistantChatResponseSchema = z
  .object({
    caseId: z.string(),
    userMessage: AssistantMessageSchema,
    assistantMessage: AssistantMessageSchema,
    contextSummary: AssistantContextSummarySchema,
    role: z.enum(['patient', 'doctor']).optional(),
  })
  .passthrough();
