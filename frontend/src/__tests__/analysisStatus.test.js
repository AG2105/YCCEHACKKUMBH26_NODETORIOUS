import { describe, it, expect } from 'vitest';
import { analysisFailure, clinicalEvidenceFailure } from '../lib/analysisStatus';

describe('clinical failure diagnosis', () => {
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
