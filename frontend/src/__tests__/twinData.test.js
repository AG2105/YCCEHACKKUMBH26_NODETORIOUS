import { describe, expect, it, vi } from 'vitest';
import { deriveExclusiveFromCcf, loadLive } from '../components/twin/data';
import { candidates, compile, suggestCloneKillRate } from '../components/twin/experiment';
import { formatBurdenDelta, normalize, sample } from '../components/twin/model';
import { api } from '../lib/api';
vi.mock('../lib/api', () => ({ api: vi.fn() }));

describe('3D tumour data loading', () => {
  it('loads mutation pages four at a time while preserving order', async () => {
    let active = 0, peak = 0;
    const signal = new AbortController().signal;
    api.mockImplementation(async (path, options) => {
      expect(options.signal).toBe(signal);
      if (path.endsWith('/results?limit=50')) return { items: [{ moduleId: 'clonalEvolution' }] };
      if (path.endsWith('/results/clonalEvolution')) return { result: { data: { clones: [{ cloneId: 'c1', exclusivePopulationFraction: 0.8 }] } } };
      if (path === '/profiles/profile:test') return { sampleMetadata: [{ sampleId: 'SYNTHETIC' }] };
      const page = Number(new URL(path, 'http://test').searchParams.get('page'));
      if (page > 1) {
        peak = Math.max(peak, ++active);
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
      }
      return { items: Array.from({ length: 100 }, (_, index) => ({ mutationId: `m${(page - 1) * 100 + index}` })), pagination: { total: 500 } };
    });
    const result = await loadLive('analysis:test', 'profile:test', signal);
    expect(result.mutations.map(mutation => mutation.mutationId)).toEqual(Array.from({ length: 500 }, (_, index) => `m${index}`));
    expect(peak).toBe(4);
  });

  it('derives illustrative linear-nested exclusive fractions from sorted CCFs when missing', () => {
    const out = deriveExclusiveFromCcf([
      { cloneId: 'c1', cellularPrevalence: 0.926 },
      { cloneId: 'c2', cellularPrevalence: 0.575 },
      { cloneId: 'c3', cellularPrevalence: 0.275 },
    ]);
    expect(out.map(c => +c.exclusivePopulationFraction.toFixed(3))).toEqual([0.351, 0.3, 0.275]);
  });

  it('builds drug candidates from CIViC clinicalReport therapies and omits unrelated fallback drugs', () => {
    const out = candidates({
      clinicalReport: {
        results: [
          {
            gene: 'PIK3CA',
            variant: { name: 'H1047R' },
            evidence: [
              {
                id: 1,
                therapies: [{ id: 101, name: 'Alpelisib' }],
                disease: { name: 'Breast Cancer' },
                evidenceLevel: 'A',
                description: 'Predictive sensitivity in PIK3CA-mutant breast cancer.',
                match: { directlyApplicable: true },
              },
              {
                id: 2,
                therapies: [{ id: 202, name: 'Vemurafenib' }],
                disease: { name: 'Melanoma' },
                evidenceLevel: 'B',
                description: 'Cross-context melanoma record.',
                match: { directlyApplicable: false },
              },
            ],
            assertions: [],
          },
        ],
      },
      resistance: { relationships: [{ drugId: 'drug:random' }] },
    });
    expect(out.map(d => d.name)).toEqual(['Alpelisib', 'Vemurafenib']);
    expect(out[0]).toMatchObject({ id: 'civic:therapy:101', directlyApplicable: true, bestLevel: 'A', targets: ['PIK3CA H1047R'] });
    expect(out[1]).toMatchObject({ id: 'civic:therapy:202', directlyApplicable: false, bestLevel: 'B' });
  });

  it('formats burden delta accurately and avoids -0.0%', () => {
    expect(formatBurdenDelta(0.926, 0.926)).toBe('0.0%');
    expect(formatBurdenDelta(0.9259, 0.926)).toBe('0.0%');
    expect(formatBurdenDelta(0.463, 0.926)).toBe('-50.0%');
    expect(formatBurdenDelta(1.1112, 0.926)).toBe('+20.0%');
    expect(formatBurdenDelta(0.5, 0)).toBe('Unavailable');
  });

  it('samples simulated burden changes across days and compiles sequential drug phases', () => {
    const clones = [
      { cloneId: 'c1', exclusivePopulationFraction: 0.6 },
      { cloneId: 'c2', exclusivePopulationFraction: 0.4 },
    ];
    const nodes = [
      { id: 'tumor', data: { kind: 'tumor' } },
      { id: 'plan', data: { kind: 'plan' } },
      { id: 'output', data: { kind: 'output' } },
      { id: 'd1', data: { kind: 'drug', drug: 'civic:therapy:101', start: 0, end: 21 } },
      { id: 'd2', data: { kind: 'drug', drug: 'civic:therapy:101', start: 21, end: 42 } },
    ];
    const edges = [
      { source: 'tumor', target: 'plan' },
      { source: 'plan', target: 'output' },
      { source: 'd1', target: 'plan' },
      { source: 'd2', target: 'plan' },
    ];
    const compiled = compile(
      nodes,
      edges,
      clones,
      42,
      { c1: '0.05', c2: '0.05' },
      { 'civic:therapy:101': { c1: '0.12', c2: '0.08' } },
    );
    expect(compiled.hypotheticalTherapySchedule).toHaveLength(2);
    const model = normalize(clones, {
      timeUnit: 'days',
      populationUnit: 'relative_burden',
      timePoints: [0, 10, 20],
      populationTrajectories: [
        { cloneId: 'c1', values: [0.6, 0.3, 0.15] },
        { cloneId: 'c2', values: [0.4, 0.35, 0.3] },
      ],
      totalTumourBurden: [1.0, 0.65, 0.45],
      hypotheticalTherapySchedule: [],
    });
    const mid = sample(model, 10);
    expect(mid.total).toBeCloseTo(0.65, 6);
    expect(formatBurdenDelta(mid.total, model.initial)).toBe('-35.0%');
  });

  it('differentiates illustrative kill rates per clone from CIViC target and direction overlap', () => {
    const drug = {
      evidence: [
        { mutationIds: ['m1'], gene: 'PIK3CA', directlyApplicable: true, originalEvidenceLevel: 'A', significance: 'SENSITIVITYRESPONSE', evidenceDirection: 'SUPPORTS' },
        { mutationIds: ['m2'], gene: 'ESR1', directlyApplicable: true, originalEvidenceLevel: 'B', significance: 'RESISTANCE', evidenceDirection: 'SUPPORTS' },
      ],
    };
    const mutationsById = new Map([
      ['m1', { gene: 'PIK3CA' }],
      ['m2', { gene: 'ESR1' }],
      ['m3', { gene: 'TP53' }],
    ]);
    expect(suggestCloneKillRate(drug, { mutationIds: ['m1'] }, mutationsById)).toEqual({ rate: '0.045', rationale: 'Sensitive · Lvl A' });
    expect(suggestCloneKillRate(drug, { mutationIds: ['m2'] }, mutationsById)).toEqual({ rate: '0.000', rationale: 'Resistant (CIViC)' });
    expect(suggestCloneKillRate(drug, { mutationIds: ['m3'] }, mutationsById)).toEqual({ rate: '0.002', rationale: 'Untargeted' });
  });
});
