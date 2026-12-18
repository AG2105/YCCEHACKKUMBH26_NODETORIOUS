import { z } from 'zod';
export const idSchema=z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const versionSchema=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
export const pageSchema=z.object({page:z.coerce.number().int().min(1).max(10000).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)});
const nullable=z.string().nullable();
export const measurementSchema=z.object({
 schemaVersion:z.literal('1.0.0'),measurementId:z.string(),drugId:z.string(),cellLineId:z.string(),
 cellLineName:nullable,cancerType:nullable,sourceIdentifiers:z.record(z.string(),z.string()),
 metric:z.enum(['LN_IC50','IC50','AUC','LOG_FOLD_CHANGE']),value:z.number().finite(),unit:z.string().min(1),
 experimentalContext:z.literal('CELL_LINE'),responseDirection:z.literal('LOWER_VALUE_MORE_INHIBITION'),
 concentrationMinMicromolar:z.number().nonnegative().nullable(),concentrationMaxMicromolar:z.number().nonnegative().nullable(),
 sourceRow:z.number().int().positive(),sourceRecordId:nullable,datasetId:idSchema,datasetVersion:versionSchema,
 sourceUrl:z.string().url(),warnings:z.array(z.string()),
}).strict();
export const drugSchema=z.object({drugId:z.string(),sourceDrugId:z.string(),name:z.string(),targetNames:z.array(z.string()),originalTargetAnnotation:nullable,source:z.enum(['GDSC1','GDSC2','PRISM']),measurementCount:z.number().int().nonnegative()}).strict();
export const cohortSampleSchema=z.object({
 schemaVersion:z.literal('1.0.0'),sampleId:z.string(),patientId:z.string(),groupId:z.string(),studyId:z.string(),
 sourceSampleId:z.string(),sourcePatientId:z.string(),sampleType:nullable,cancerType:nullable,genomeBuild:nullable,
 split:z.enum(['train','dev','held_out']),genes:z.array(z.string()),
 mutations:z.array(z.object({gene:nullable,entrezGeneId:z.number().int().nullable(),chromosome:nullable,position:z.number().int().nullable(),referenceAllele:nullable,alternateAllele:nullable,proteinChange:nullable,mutationType:nullable,genomeBuild:nullable})),
 clinicalAttributes:z.record(z.string(),z.string()),patientAttributes:z.record(z.string(),z.string()),
 outcomes:z.object({overallSurvivalMonths:z.number().nonnegative().nullable(),overallSurvivalEvent:z.boolean().nullable()}),
 mutationCoverage:z.literal('RECORDED_VARIANTS_ONLY'),
}).strict();
export const manifestSchema=z.object({
 schemaVersion:z.literal('1.0.0'),kind:z.enum(['drugs','cohorts']),datasetId:idSchema,version:versionSchema,
 source:z.string().min(1),sourceUrl:z.string().url(),sourceVersion:z.string().min(1),licenseUrl:z.string().url(),
 retrievedAt:z.string().datetime(),createdAt:z.string().datetime(),researchOnly:z.literal(true),
 coverage:z.object({scope:z.enum(['complete_input','bounded_subset']),description:z.string()}),
 files:z.record(z.string().regex(/^[a-z][a-z0-9_-]*\.(?:json|ndjson)$/),z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().nonnegative(),records:z.number().int().nonnegative()})),
 statistics:z.record(z.string(),z.unknown()),metadata:z.record(z.string(),z.unknown()),warnings:z.array(z.string()),
}).strict();
