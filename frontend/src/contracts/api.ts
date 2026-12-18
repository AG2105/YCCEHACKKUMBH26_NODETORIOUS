import { z } from 'zod';

export const UserSchema = z
  .object({
    id: z.string().optional(),
    userId: z.string().optional(),
    email: z.string().email(),
    name: z.string(),
    provider: z.string().optional(),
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
