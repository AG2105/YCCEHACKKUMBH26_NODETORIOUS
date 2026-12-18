import { describe, expect, it } from 'vitest';
import { resolveModuleResultState } from '../features/science/resultResolver';
import {
  buildClonalTreeElements,
  buildKnowledgeGraphElements,
  buildResistanceHeatmap,
  computeRelativeFractions,
} from '../features/science/chartTransforms';

describe('resolveModuleResultState', () => {
  it('shows missing scientific prerequisites with in-tab configuration instead of a generic failure', () => {
    const state = resolveModuleResultState({moduleId:'signatures', analysis:{modules:[{moduleId:'signatures',status:'SKIPPED',skipReason:'UNSUPPORTED_CONFIGURATION'}]}, capability:{state:'available'}});
    expect(state.kind).toBe('prerequisites');
    expect(state.moduleId).toBe('signatures');
    expect(state.reason).not.toContain('UNSUPPORTED_CONFIGURATION');
  });
  it('returns disabled when capability is disabled', () => {
    const res = resolveModuleResultState({
      moduleId: 'signatures',
      analysis: { status: 'COMPLETED', slots: [] },
      capability: { state: 'disabled', reason: 'Gated' },
    });
    expect(res.kind).toBe('disabled');
  });

  it('returns not_requested when slot is absent from completed run', () => {
    const res = resolveModuleResultState({
      moduleId: 'pathways',
      analysis: { status: 'COMPLETED', slots: [{ moduleId: 'clinicalEvidence', status: 'COMPLETED' }] },
      capability: { state: 'available' },
    });
    expect(res.kind).toBe('not_requested');
  });

  it('returns invalid_contract on CONTRACT_MISMATCH error', () => {
    const res = resolveModuleResultState({
      moduleId: 'pathways',
      analysis: { status: 'COMPLETED', slots: [{ moduleId: 'pathways', status: 'COMPLETED' }] },
      capability: { state: 'available' },
      resultQuery: { isError: true, error: { code: 'CONTRACT_MISMATCH', message: 'Bad schema' } },
    });
    expect(res.kind).toBe('invalid_contract');
  });
});

describe('buildClonalTreeElements', () => {
  it('keeps unresolved clones disconnected', () => {
    const elements = buildClonalTreeElements([
      { cloneId: 'c1', cellularPrevalence: 0.9, parentCloneId: null, classification: 'TRUNK' },
      { cloneId: 'c2', cellularPrevalence: 0.4, parentCloneId: null, classification: 'BRANCH' },
      { cloneId: 'c3', cellularPrevalence: 0.3, parentCloneId: 'c1', classification: 'BRANCH' },
    ]);
    const edges = elements.filter(e => e.data.source);
    expect(edges).toHaveLength(1);
    expect(edges[0].data.source).toBe('c1');
    expect(edges[0].data.target).toBe('c3');
  });
});

describe('buildResistanceHeatmap', () => {
  it('keeps UNKNOWN scores as null instead of 0', () => {
    const matrix = buildResistanceHeatmap([
      { cloneId: 'c1', drugId: 'd1', status: 'UNKNOWN', score: null },
      { cloneId: 'c1', drugId: 'd2', status: 'SUPPORTED', score: 0.25 },
    ]);
    expect(matrix.z[0][0]).toBeNull();
    expect(matrix.z[0][1]).toBe(0.25);
  });
});

describe('computeRelativeFractions', () => {
  it('divides by totalTumourBurden only when total > 0', () => {
    const rel = computeRelativeFractions(
      [{ cloneId: 'c1', values: [0.5, 0] }],
      [1.0, 0],
    );
    expect(rel[0].values).toEqual([0.5, null]);
  });
});

describe('buildKnowledgeGraphElements', () => {
  it('maps nodes and edges preserving IDs and relationships', () => {
    const res = buildKnowledgeGraphElements({
      nodes: [{ id: 'g:BRAF', type: 'Gene', label: 'BRAF' }],
      edges: [{ id: 'e1', source: 'm:1', target: 'g:BRAF', relationship: 'AFFECTS' }],
    });
    expect(res.nodes[0].data.type).toBe('Gene');
    expect(res.edges[0].data.relationship).toBe('AFFECTS');
  });
});

it('renders completed saved results even when the execution service is now disabled', () => {
  const state = resolveModuleResultState({
    moduleId: 'signatures',
    analysis: { slots: [{ moduleId: 'signatures', status: 'COMPLETED' }] },
    capability: { state: 'disabled' },
    resultQuery: { data: { result: { data: { saved: true } } } },
  });
  expect(state.kind).toBe('completed');
  expect(state.data.saved).toBe(true);
});
