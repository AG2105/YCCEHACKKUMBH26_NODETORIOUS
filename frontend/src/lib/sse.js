import { useEffect, useRef, useState } from 'react';
import { createParser } from 'eventsource-parser';
import { useQueryClient } from '@tanstack/react-query';
import { session } from './api';
import { queryKeys } from './query/keys';
import { useUserScope } from './query/hooks';

const API = import.meta.env.VITE_API_BASE_URL || '/api/v1';

const TERMINAL_STATUSES = new Set(['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED']);

/**
 * Pure SSE event reducer for unit testing and stream state updates.
 */
export function applySseEvent(prev, { event, data, id }) {
  const nextSeq = id && /^\d+$/.test(String(id)) ? Number(id) : prev.lastSequence;
  if (id && /^\d+$/.test(String(id)) && Number(id) <= prev.lastSequence) {
    return prev; // Deduplicate replayed/stale events
  }

  let parsed = null;
  if (typeof data === 'string' && data.trim()) {
    try {
      parsed = JSON.parse(data);
    } catch {
      parsed = null;
    }
  } else if (data && typeof data === 'object') {
    parsed = data;
  }

  if (event === 'snapshot' && parsed) {
    return {
      ...prev,
      lastSequence: typeof parsed.sequence === 'number' ? Math.max(prev.lastSequence, parsed.sequence) : prev.lastSequence,
      snapshot: parsed,
      needsResync: false,
    };
  }

  if (event === 'resync_required') {
    return { ...prev, needsResync: true };
  }

  return {
    ...prev,
    lastSequence: nextSeq,
    lastEvent: { type: event, payload: parsed, sequence: nextSeq },
  };
}

/**
 * Connects to GET /api/v1/analyses/:analysisId/events using bearer-authenticated fetch.
 * Falls back to 'polling' state if SSE fails after bounded retries.
 */
export function useAnalysisEvents(analysisId, status) {
  const qc = useQueryClient();
  const scope = useUserScope();
  const isActive = status === 'QUEUED' || status === 'RUNNING';
  const [connectionState, setConnectionState] = useState('idle');
  const [snapshot, setSnapshot] = useState(null);
  const sseStateRef = useRef({ lastSequence: 0, snapshot: null, lastEvent: null, needsResync: false });

  useEffect(() => {
    if (!analysisId || !isActive) {
      return undefined;
    }

    sseStateRef.current = { lastSequence: 0, snapshot: null, lastEvent: null, needsResync: false };
    let cancelled = false;
    let attempt = 0;
    let controller = null;
    let retryTimer = null;

    async function connect() {
      if (cancelled) return;
      const token = session.get();
      if (!token) {
        setConnectionState('closed');
        return;
      }

      controller = new AbortController();
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        const headers = { Authorization: `Bearer ${token}` };
        if (sseStateRef.current.lastSequence > 0) {
          headers['Last-Event-ID'] = String(sseStateRef.current.lastSequence);
        }

        const res = await fetch(`${API}/analyses/${analysisId}/events`, {
          headers,
          signal: controller.signal,
        });

        if (res.status === 401) {
          window.dispatchEvent(new Event('helix:expired'));
          setConnectionState('closed');
          return;
        }

        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }

        setConnectionState('live');
        attempt = 0;

        const parser = createParser({
          onEvent(ev) {
            const next = applySseEvent(sseStateRef.current, {
              event: ev.event || 'message',
              data: ev.data,
              id: ev.id,
            });
            if (next === sseStateRef.current) return;
            sseStateRef.current = next;

            if (ev.event === 'snapshot' && next.snapshot) {
              setSnapshot(next.snapshot);
            }

            if (ev.event === 'resync_required') {
              qc.invalidateQueries({ queryKey: queryKeys.analysisStatus(scope, analysisId) });
              controller?.abort();
              return;
            }

            qc.invalidateQueries({ queryKey: queryKeys.analysisStatus(scope, analysisId) });
            qc.invalidateQueries({ queryKey: queryKeys.analysisSummary(scope, analysisId) });

            const evStatus = ev.event === 'snapshot' ? next.snapshot?.status : next.lastEvent?.payload?.status;
            if (evStatus && TERMINAL_STATUSES.has(evStatus)) {
              setConnectionState('closed');
              qc.invalidateQueries({ queryKey: queryKeys.analysisReport(scope, analysisId) });
              qc.invalidateQueries({ queryKey: ['profile', scope] });
            }
          },
        });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          parser.feed(decoder.decode(value, { stream: true }));
        }

        if (!cancelled) {
          qc.invalidateQueries({ queryKey: queryKeys.analysisStatus(scope, analysisId) });
          qc.invalidateQueries({ queryKey: queryKeys.analysisSummary(scope, analysisId) });
          setConnectionState('polling');
        }
        if (!cancelled && sseStateRef.current.needsResync) {
          sseStateRef.current.needsResync = false;
          retryTimer = setTimeout(connect, 500);
        }
      } catch (err) {
        if (cancelled || err?.name === 'AbortError') return;
        attempt += 1;
        if (attempt >= 4) {
          setConnectionState('polling');
          return;
        }
        const delay = Math.min(10000, 1000 * 2 ** (attempt - 1));
        setConnectionState('reconnecting');
        retryTimer = setTimeout(connect, delay);
      }
    }

    connect();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      controller?.abort();
      setConnectionState('idle');
    };
  }, [analysisId, isActive, qc, scope]);

  return {
    connectionState: isActive ? connectionState : 'closed',
    snapshot,
  };
}
