import { describe, expect, it, vi } from 'vitest';
import { loadLive } from '../components/twin/data';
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
});
