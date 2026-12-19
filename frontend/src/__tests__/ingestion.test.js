import { describe, expect, it } from 'vitest';
import {
  buildAutoAnalysisPayload,
  buildIngestionOptions,
  DEFAULT_DRUG_IDS,
  FULL_ANALYSIS_MODULES,
  purityPercentToFraction,
} from '../features/ingestion/ingestionUtils';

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

describe('buildAutoAnalysisPayload', () => {
  it('supplies explicit run-scoped CN=2 and multiplicity=1 defaults for feasible single-sample MAF profiles', () => {
    const payload = buildAutoAnalysisPayload({
      sampleMetadata: [{ sampleId: 'S1', tumourPurity: 0.8, metadata: {} }],
      copyNumberSegments: [],
      mutations: [
        { mutationId: 'm1', sampleId: 'S1', genomeBuild: 'GRCh38', chromosome: '17', position: 100, endPosition: 100, vaf: 0.36, totalCopyNumber: null, filters: ['PASS'] },
      ],
    });
    expect(payload.modules).toEqual(FULL_ANALYSIS_MODULES);
    expect(payload.parameters.tumorResearch).toEqual({ network: true });
    expect(payload.parameters.resistanceForecast).toEqual({ drugIds: DEFAULT_DRUG_IDS });
    expect(payload.parameters.clonalEvolution).toEqual({
      mutationMultiplicity: 1,
      mutationInputs: { m1: { totalCopyNumber: 2 } },
    });
  });

  it('omits clonal defaults when VAF exceeds feasible CCF at diploid CN=2', () => {
    const payload = buildAutoAnalysisPayload({
      sampleMetadata: [{ sampleId: 'S1', tumourPurity: 0.5, metadata: {} }],
      copyNumberSegments: [],
      mutations: [
        { mutationId: 'm1', sampleId: 'S1', genomeBuild: 'GRCh38', chromosome: '17', position: 100, endPosition: 100, vaf: 0.45, totalCopyNumber: null, filters: ['PASS'] },
      ],
    });
    expect(payload.parameters.clonalEvolution).toBeUndefined();
  });
});
