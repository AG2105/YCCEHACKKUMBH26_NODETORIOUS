import { describe, expect, it } from 'vitest';
import { applySseEvent } from '../lib/sse';

describe('applySseEvent', () => {
  const initial = { lastSequence: 0, snapshot: null, lastEvent: null, needsResync: false };

  it('applies initial snapshot and advances sequence', () => {
    const next = applySseEvent(initial, {
      event: 'snapshot',
      data: JSON.stringify({ status: 'RUNNING', progress: 0.25, sequence: 3 }),
    });
    expect(next.lastSequence).toBe(3);
    expect(next.snapshot.status).toBe('RUNNING');
  });

  it('deduplicates events with sequence <= lastSequence', () => {
    const state = { ...initial, lastSequence: 5 };
    const next = applySseEvent(state, {
      event: 'module.progress',
      id: '4',
      data: JSON.stringify({ status: 'RUNNING' }),
    });
    expect(next).toBe(state);
  });

  it('handles resync_required events', () => {
    const next = applySseEvent(initial, { event: 'resync_required', data: '{}' });
    expect(next.needsResync).toBe(true);
  });
});
