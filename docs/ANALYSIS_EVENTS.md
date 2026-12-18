# Persisted analysis events and SSE

`GET /api/v1/analyses/:analysisId/events` is an SSE stream. It uses persisted MongoDB events and bounded polling, not a process-local EventEmitter or mandatory change streams, so standalone MongoDB and a separate worker process are supported.

```sh
curl -N http://localhost:8000/api/v1/analyses/analysis:YOUR_UUID/events
curl -N -H 'Last-Event-ID: 12' http://localhost:8000/api/v1/analyses/analysis:YOUR_UUID/events
```

Headers: text/event-stream, no-cache/no-transform, keep-alive and X-Accel-Buffering:no. The initial `snapshot` event has no SSE id; it contains status, execution progress, successful coverage and current sequence. It is a resynchronization aid, not an instruction to discard replay. Normal events have monotonic integer `id` values scoped to the analysis. Last-Event-ID must be a nonnegative safe decimal not ahead of the current sequence. Replay returns events with sequence greater than that ID; default reconnect without ID replays from zero.

Event types implemented: analysis.queued, analysis.started, module.started, module.progress, module.completed, module.failed, module.skipped, module.retry_scheduled, analysis.progress (supported for state updates), analysis.cancellation_requested, analysis.completed, analysis.partially_completed, analysis.failed and analysis.cancelled. Running cancellation is requested first and finalized by the worker or expired-lease recovery. Queued cancellation finalizes immediately. State events include actual persisted progress/coverage; module events also include module status, attempt and allowlisted stage. There are no fake time-based percentages or raw genomic/provider payloads in events.

## Ordering and publication

Each run has a compare-and-swap sequence and a bounded pending-event outbox. The authoritative state transition and event intent are one MongoDB document update. Outbox entries flush to analysis_events with unique (analysisId, sequence), then are removed. Flushing always starts with the oldest pending event; idempotent upserts allow multiple API/worker processes to repair an interrupted flush. This avoids losing a committed transition's event or replaying later sequences before a missing older insertion. Sequence gaps are not fabricated progress. API polling can flush the outbox after a worker disconnects.

The outbox is capped at 128 entries; a stuck backlog causes an explicit failure/recovery condition, not silent truncation. Events are separate bounded documents. Polling returns at most ANALYSIS_REPLAY_LIMIT per batch (default 500, max environment setting 1000). After a connection replays more than 5000 events it sends `resync_required` and closes; because the check occurs at batch boundaries, at most one additional bounded batch can be sent. Fetch status and reconnect with its snapshot sequence if old detailed replay is unnecessary. No payload contains uploaded contents, sample IDs, freeform provider messages or request bodies.

Heartbeat comments (`: heartbeat`) are emitted on idle polling iterations at the configured heartbeat interval (default 15 seconds). Delivery is subject to event-loop/database latency; this is not a hard real-time guarantee. Streams close after the terminal event backlog is drained. Client disconnect aborts polling/drain waits and removes its listeners. Backpressure waits for `drain` before fetching more; a slow client cannot accumulate an unbounded internal event queue. Listener count is bounded per connection, with no global subscriber registry. Deployments still need external connection/admission limits; no production gateway is included.

## Retention

No automatic TTL deletion is enabled in this milestone. Historical events remain until an operator-coordinated retention policy is introduced. This preserves reconnect semantics without silently deleting history. There is no public destructive retention endpoint. If an operator manually prunes history, clients must fetch status and start from the snapshot sequence; arbitrary retention pruning is outside the tested replay guarantees. Old unused artifact chunks have a separate quiescent cleanup helper and are not SSE events.

## Postman

Open the events URL with GET in an SSE-capable Postman version, or use curl -N. Do not use POST or add a request body. Save the latest event id and set Last-Event-ID for reconnect testing. Standard JSON envelopes apply to validation errors before streaming begins; the SSE body itself is intentionally not wrapped in a JSON response envelope. After headers are sent, a storage failure closes the stream so the client can reconnect and resynchronize.
