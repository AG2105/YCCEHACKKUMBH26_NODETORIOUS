import { describe, expect, it } from 'vitest';
import { buildIngestionOptions, purityPercentToFraction } from '../features/ingestion/ingestionUtils';

describe('purityPercentToFraction', () => {
  it('returns null for blank input', () => {
    expect(purityPercentToFraction('')).toBeNull();
    expect(purityPercentToFraction(null)).toBeNull();
  });

  it('converts percentage 0-100 to 0-1 fraction', () => {
    expect(purityPercentToFraction('80')).toBe(0.8);
    expect(purityPercentToFraction('33.3')).toBe(0.333);
  });

  it('rejects out-of-range purity', () => {
    expect(() => purityPercentToFraction('120')).toThrow();
    expect(() => purityPercentToFraction('-5')).toThrow();
  });
});

describe('buildIngestionOptions', () => {
  it('omits null metadata and preserves multiplicities', () => {
    const opts = buildIngestionOptions({
      caseId: 'case:1',
      selectedSample: 'S1',
      configValues: {
        genomeBuild: 'GRCh38',
        tumourPurityPercent: '80',
        ploidy: '',
        sequencingType: 'WGS',
        sampleType: '',
        cancerType: '',
      },
      multiplicities: [{ mutationId: 'm1', multiplicity: 2 }],
    });
    expect(opts.selectedSample).toBe('S1');
    expect(opts.metadata.tumourPurity).toBe(0.8);
    expect(opts.metadata.ploidy).toBeUndefined();
    expect(opts.metadata.metadata.clonality.mutationMultiplicities).toEqual({ m1: 2 });
  });
});
