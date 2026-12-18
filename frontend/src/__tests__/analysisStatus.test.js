import { describe, expect, it } from 'vitest';
import { analysisFailure, clinicalReportFailure } from '../lib/analysisStatus';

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
});
