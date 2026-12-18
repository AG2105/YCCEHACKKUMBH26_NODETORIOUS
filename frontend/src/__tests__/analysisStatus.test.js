import { describe, expect, it } from 'vitest';
import { analysisFailure, clinicalReportFailure, clinicalEvidenceFailure } from '../lib/analysisStatus';

describe('clinical failure diagnostics', () => {
  const job = { status: 'FAILED', modules: [{ status: 'FAILED', errors: [{ code: 'MODULE_FAILED' }] }] };
  it('uses saved annotation diagnostics instead of a generic module or provider failure', () => {
    const report = {
      status: 'unavailable', unresolved: [],
      results: [{ status: 'insufficient_annotation' }],
      annotationResults: [{ summary: { fallbackCount: 5 } }],
    };
    expect(analysisFailure(job, report)).toMatchObject({ code: 'ANNOTATION_UNAVAILABLE' });
    expect(analysisFailure(job, report).message).toContain('protein changes');
  });
  it('distinguishes missing input from failed evidence retrieval', () => {
    expect(clinicalReportFailure({ status: 'unavailable', unresolved: [{ mutationId: 'm' }], results: [] }).code).toBe('MISSING_INPUT_FIELDS');
    expect(clinicalReportFailure({ status: 'partial', results: [{ status: 'provider_unavailable' }] }).code).toBe('PROVIDER_UNAVAILABLE');
    expect(clinicalReportFailure({ status: 'complete', results: [] })).toBeNull();
  });
  it('retains worker failures when no report is available', () => {
    expect(analysisFailure({ modules: [{ status: 'FAILED', errors: [{ code: 'TIMEOUT' }] }] }).code).toBe('TIMEOUT');
  });
  it('reads failed slots when modules is empty', () => {
    expect(analysisFailure({ modules: [], slots: [{ status: 'FAILED', errors: [{ code: 'SERVICE_UNAVAILABLE' }] }] }).code).toBe('SERVICE_UNAVAILABLE');
  });
  it('diagnoses older noncoding reports without claiming a provider outage', () => {
    const diagnosis = clinicalEvidenceFailure({ results: [{ status: 'insufficient_annotation' }], annotationResults: [{ annotatedMutations: [{ annotationSource: 'ensembl_vep', proteinChange: null, consequence: 'intron_variant' }] }] });
    expect(diagnosis.code).toBe('MISSING_INPUT_FIELDS');
    expect(diagnosis.message).toContain('genome build');
  });
  it('retains genuine provider failures', () => {
    expect(clinicalEvidenceFailure({ results: [{ status: 'provider_unavailable' }] }).code).toBe('PROVIDER_UNAVAILABLE');
    expect(clinicalEvidenceFailure({ results: [{ status: 'variant_not_found' }] })).toBeNull();
  });
});
