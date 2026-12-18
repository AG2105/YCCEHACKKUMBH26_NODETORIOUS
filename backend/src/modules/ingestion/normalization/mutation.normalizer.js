import { createHash } from 'node:crypto';
import { validateContract } from '../../../contracts/validator.js';
import { requireValue } from '../ingestion.errors.js';
import { chromosome, numeric, optional } from './primitives.js';
import { calculateVaf } from './vaf.calculator.js';
export function normalizeRecord(raw, sampleId, build, sourceRecordId) {
  let position = numeric(raw.position, true), ref = String(raw.ref).toUpperCase(), alt = String(raw.alt).toUpperCase();
  requireValue(position > 0, 'Position must be a positive integer');
  requireValue(/^[ACGTN]+$/.test(ref) && /^[ACGTN]+$/.test(alt), 'Unsupported allele or unresolved unanchored indel');
  requireValue(ref !== alt, 'Reference and alternate alleles are identical');
  if (raw.end !== undefined) requireValue(numeric(raw.end,true) === position + ref.length - 1, 'Source coordinate/allele mismatch');
  while (ref.length > 1 && alt.length > 1 && ref.at(-1) === alt.at(-1)) { ref = ref.slice(0,-1); alt = alt.slice(0,-1); }
  while (ref.length > 1 && alt.length > 1 && ref[0] === alt[0]) { ref = ref.slice(1); alt = alt.slice(1); position++; }
  const variantType = ref.length === alt.length ? (ref.length === 1 ? 'SBS' : 'MNV') : ref.length === 1 && alt.startsWith(ref) ? 'INS' : alt.length === 1 && ref.startsWith(alt) ? 'DEL' : 'COMPLEX';
  const chr = chromosome(raw.chromosome);
  const mutationId = `mutation:${createHash('sha256').update(JSON.stringify([sampleId,build,chr,position,ref,alt])).digest('hex')}`;
  const vaf = calculateVaf(raw);
  const mutation = { schemaVersion:'1.0.0', mutationId, sampleId, chromosome:chr, position, endPosition: position+ref.length-1, referenceAllele:ref, alternateAllele:alt, genomeBuild:build, variantType, gene:optional(raw.gene), geneId:optional(raw.geneId), transcriptId:optional(raw.transcriptId), consequence:optional(raw.consequence), proteinChange:optional(raw.proteinChange), referenceReadCount:vaf.referenceReadCount, alternateReadCount:vaf.alternateReadCount, totalReadDepth:vaf.totalReadDepth, vaf:vaf.vaf, totalCopyNumber:null, minorCopyNumber:null, qualityScore:numeric(raw.quality), filters: raw.filters ?? [], sourceRecordId };
  requireValue(validateContract('NormalizedMutation',mutation).valid, 'Mutation fails shared contract validation');
  return { mutation, vafMethod:vaf.method, inconsistentVaf:vaf.inconsistent, referenceNormalization: variantType === 'INS' || variantType === 'DEL' ? 'UNRESOLVED_LEFT_ALIGNMENT' : 'REFERENCE_UNVERIFIED' };
}
