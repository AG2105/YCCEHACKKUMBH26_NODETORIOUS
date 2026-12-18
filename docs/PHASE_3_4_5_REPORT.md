# Phases 3, 4 and 5 implementation report

Implemented analysis run management, MongoDB-backed dependency-aware background execution, validated artifacts, retry/cancellation/recovery, progress and cross-process SSE. No Phase 6 HTTP clients, biological algorithms, production fake handlers, report generation, Redis, frontend or auth were added. Existing Phase 2 working-tree changes were preserved. Nothing was committed or pushed.

## 1. Files created and modified

Created:

- `backend/src/models/analysis.js` — four model factories and index initialization.
- `backend/src/modules/analysis/config.js`, `registry.js`, `state.js`, `analysis.service.js`, `worker.js`, `analysis.routes.js`.
- `backend/src/workers/analysis.worker.js` — independent production process entrypoint.
- `backend/scripts/recover-analyses.js`, `benchmark-orchestration.js`.
- `backend/tests/analysis.test.js`, `backend/tests/helpers/analysisHarness.js` — isolated synthetic handlers/harness only.
- `docs/ANALYSIS_ORCHESTRATION.md`, `ANALYSIS_MODULE_REGISTRY.md`, `ANALYSIS_EVENTS.md`, this report.

Updated app registration, database/index startup, Zod configuration, `.env.example`, scripts/package.json, case archival coordination and root/backend README. The pre-existing Phase 2 files/dependency changes remain uncommitted; the overall diff therefore includes both milestones. `.env`, existing credentials, shared contracts, teammate annotation/network/ML/frontend implementations and all pre-existing regression tests were preserved.

## 2. Dependencies and commands

No additional runtime or development dependency beyond the existing Phase 2 working tree. Reused Mongoose/Zod/Ajv/Supertest/Vitest/mongodb-memory-server and Node built-ins.

New scripts: `npm run worker`, `recover:analyses`, `smoke:analysis`, `benchmark:orchestration`. Production worker and Express startup are separate. Default worker registry has no synthetic implementations.

## 3. Database models and indexes

- AnalysisRun: canonical/pipeline versions, profile/case, bounded plan/current slots, configuration/fingerprint, queue state, progress/coverage, cancellation, worker ownership, summaries/timestamps and bounded event outbox. Unique analysisId/dedupeKey; partial unique retryOf (one linked child per parent); queued claim, profile list, case-active and expired-lease indexes.
- AnalysisModuleRun: unique attemptId and analysisId/moduleId/attempt, actual attempt lifecycle, dependency/version snapshots, duration, artifact and sanitized failures. Current progress is authoritative in the run slot; attempt rows preserve start/final history snapshots.
- AnalysisArtifact: bounded chunk/header records, unique artifactId/ordinal and run/module/attempt lookup; size/hash/chunk count, versions/provenance metadata and validation state. Full scientific payload remains in capped chunks.
- AnalysisEvent: unique analysisId/sequence, type/module, safe bounded payload and timestamp.

Internal persistence differs from JSON Schema exchange contracts. Control arrays are bounded by <=11 registered slots and <=128 outbox entries; scientific arrays are chunked. No unbounded scientific results are embedded in the run document.

## 4. Lifecycle decisions

Only READY v1 profiles in ACTIVE cases can create runs. A short case control lease serializes creation with archival. Archival rejects QUEUED/RUNNING runs and never deletes history. Idempotency hashes profile/pipeline/canonical configuration/plan; an opaque idempotency key is also supported. Repeating a submission returns the existing run unless an intentional independent rerun is requested. Conflicting keys fail safely.

State changes use compare-and-swap and explicit module transition guards. Terminal state cannot be changed by stale workers. Actual all-success execution gives COMPLETED; mixed validated success and failure/skip gives PARTIALLY_COMPLETED; no successes gives FAILED. Cancellation is requested separately from finalized CANCELLED. Abandoned expired work is FAILED/requiresRecovery (or finalized CANCELLED), with successful partial artifacts retained. Oversized profile preflight skips unsupported execution without falsely claiming a worker crash or scientific completion.

## 5. DAG and registry

Uses the eleven existing ModuleResult identifiers, not a competing uppercase enum. Resolves hard prerequisites, optional expansion/ordering, cycles/missing IDs, deterministic parallel groups and input/reference/version readiness. Signatures do not depend on annotation. Pathways need enrichment only when gene coverage is incomplete. Independent modules continue after unrelated failures. The registry supports dependency-injected handlers, parameter validation, owner/version/policy/timeout/weight metadata and readiness callbacks.

All default production handlers are **unavailable**. The existing annotation service was inspected but uses a different biological contract and lacks an approved canonical cancellation/readiness adapter. The offline network builder is not a pathway execution handler. These implementations were not modified or silently wired through lossy adapters. New protein/literature/trial/drug-sensitivity/phylogeny identifiers require coordinated contract work where no distinct v1 output exists. See ANALYSIS_MODULE_REGISTRY.md for exact owners/mapping and Phase 6 handoff.

## 6. Worker and recovery

Atomic oldest-queued claim, random worker/lease token, heartbeat renewal, conditional ownership/cancellation/expiry checks and serialized per-process polling prevent duplicate authority. Defaults are one run/worker and two modules/run. The profile is reconstructed once, frozen and shared; unavailable-only runs avoid loading the full profile. Default worker cap is 50k combined records / 64 MiB, with explicit configured increases for measured large tests.

Shutdown stops claims and drains active jobs; entrypoint has a ten-second forced-exit cap. Expired leases are conservatively fenced, not blindly requeued. Operators must review old external work and explicitly acknowledge quiescence before compatible idempotent retry. Uncertain creation keeps its case control lease for review. Worker logs use generated correlation IDs, durations and safe codes; active lease/queue health exposes no lease token and does not falsely claim idle-worker liveness.

## 7. Artifact persistence

Full completed ModuleResult validates before storage; module/analysis/version identities and matching embedded analysisId are checked. JSON is capped (default32 MiB), hashed, split into 256 KiB base64 chunks and stored under the attempt. Reconstructed storage validates again before an atomic fenced run-slot publication makes it authoritative. Public retrieval verifies counts, size, hash and canonical contracts. Partial chunks/unpublished headers never become results just because they exist.

Late timed-out/cancelled/stale attempts cannot publish. Validated results retain warnings, scientific assumptions, model/dataset versions and provenance in the full payload. Header metadata is bounded. A quiescent operator cleanup helper removes only old unreferenced artifact candidates of terminal runs; no automatic TTL or destructive public endpoint exists.

## 8. Progress and SSE

Weighted execution activity and successful-result coverage are distinct. Resolved failed/skipped work may reach 100% execution with 0% successful coverage; it is never described as complete scientific success. Indeterminate progress is supported; numeric progress does not regress within an attempt. Throttled updates use allowlisted stages, not provider/freeform genomic messages. Retries reset only a new attempt's progress.

SSE uses durable MongoDB events, integer sequences and a bounded transactional-document outbox, not an in-memory emitter or required change streams. Supports snapshot, Last-Event-ID, persisted replay, heartbeat comments, terminal events, disconnect cleanup and drain backpressure. Poll batches default500, replay is bounded with explicit resynchronization; no automatic retention pruning is enabled. Cross-process visibility was tested with an actual spawned production worker, not merely a shared EventEmitter.

## 9. Analysis APIs

Implemented all requested core paths:

- POST/GET `/api/v1/profiles/:profileId/analyses`.
- GET `/api/v1/analyses/:analysisId`, `/status`, `/modules`, `/modules/:moduleId`, `/events`, `/results`, `/results/:moduleId`.
- POST `/api/v1/analyses/:analysisId/retry` and `/cancel`.
- GET `/api/v1/analysis/modules`; supplementary `/analysis/worker-health`.

Creation returns202 with run/profile/status/plan/status/SSE links. Lists are bounded; result listings are artifact links and each result body has a configured byte cap. Partial authoritative artifacts remain readable after failure/cancellation. All non-SSE responses use existing JSON envelopes and safe errors. Full consolidated oncology reporting is deferred to Phase 7.

## 10. Retry and cancellation

Automatic retries require explicitly retryable ExecutionFailure, idempotent registration and declared attempt limits. Permanent input/output/configuration errors and cancellation do not retry automatically. Bounded exponential backoff and new attempt IDs preserve history. Abort/timeouts are cooperative and cannot claim external computation stopped; publication fencing handles late completion.

Manual retry creates one linked child per parent via a database partial unique index, preserving independent compatible successful artifact references and invalidating failed/skipped modules plus transitive hard/optional descendants. Reused results explicitly retain original source analysis/provenance; they are not relabeled as newly computed. Changed plan/module versions reject reuse. Retry a failed child to extend lineage or request an independent run. No concurrent terminal-history rewrite occurs.

Queued cancellation finalizes immediately. Running cancellation stops new scheduling after observation, signals active handlers and later finalizes. Completed artifacts remain available; cancelled/unavailable work never supplies invented results.

## 11. Validation and test results

- Existing Phase 2 baseline: 149 tests; lint and unchanged Node/Python contracts passed.
- Final full suite: **184 tests passed across 7 files**, including all previous tests unchanged and 35 new orchestration/worker/SSE/API tests.
- `npm run lint`: passed.
- `npm run validate:contracts`: 28 canonical schemas / 66 synthetic fixtures passed.
- `python3 contracts/python/validate.py`: same shared validation passed.
- Real isolated MongoDB tested atomic claims, ownership/heartbeats, state transitions, transient/permanent/timeout failures, unavailable/readiness skips, dependency propagation, parallel/bounded scheduling, idempotency, result contracts/integrity, partial completion, cancellation/late results, manual retry reuse/invalidation/version checks, expired recovery and resource limits.
- Real HTTP streaming tested SSE reconnect/replay, headers, heartbeat/disconnect handling and terminal events. A separate Node production-worker process claimed a persisted run and exposed its unavailable-module events through database polling without registering fake results.
- API smoke/integration exercised202 creation, status/modules/results, cancel/retry error semantics and safe health summaries. No production/application database was used for tests or benchmarks.
- `git diff --check`: passed. Credentials/.env remained local, unchanged and ignored. No team module/shared contract changes.

Tests caught and corrected optional-dependency ordering assumptions, same-millisecond heartbeat renewal interpretation, terminal module transition fencing, and retry uniqueness. Synthetic helpers remain under tests and are imported only by explicit benchmark harnesses.

## 12. Measured synthetic infrastructure benchmark

Executed `npm run benchmark:orchestration` using disposable standalone MongoDB, actual persisted unique-SBS profiles and **test-only** annotation/signature fixture handlers. These are **not oncology analysis performance measurements**. Each workload verified completed synthetic runs, nine persisted events and correct exclusive competing-worker claim. All temporary data/server instances were removed at teardown.

| Persisted mutations | HTTP create ms | Competing claim ms | Reconstruction + scheduling + synthetic execution ms | Mean progress write ms | Mean artifact store ms | Result read ms | SSE delivery ms | Queued cancel ms | Concurrent synthetic handlers | Peak Node RSS MiB |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 20 | 3 | 69 | 10 | 7 | 2 | 38 | 9 | 2 | 169 |
| 10,000 | 6 | 1 | 150 | 2 | 9 | 1 | 13 | 2 | 2 | 276 |
| 100,000 | 6 | 1 | 1,243 | 2 | 2 | 1 | 12 | 2 | 2 | 913 |

Execution timing intentionally includes profile database reconstruction/freezing and synthetic fixture I/O, not just a pure scheduler CPU loop. Progress/artifact timings cover their awaited persisted operations. SSE latency is observed HTTP receipt minus persisted analysis.started event timestamp, using test polling10 ms/heartbeat20 ms rather than production1 s/15 s defaults. Cancellation measurement is queued cancellation; running cooperative cancellation is tested functionally, not benchmarked as external termination. Peak RSS is cumulative for the Node harness across ingestion/persistence/execution workloads and excludes mongod's separate process; it is not isolated worker-only memory. The large test explicitly raised worker limits to100k/128 MiB and normalization output to256 MiB; default production bounds remain lower. No Atlas, concurrent multi-process throughput or real-ML latency claim is made.

## 13. Available versus unavailable handlers

Actual default available production handlers: **none**. Registry metadata, canonical validation, queue execution and unavailable/partial/failure semantics are working. Existing annotation/network/ML interfaces require owner-approved adapters; Phase 6 blockers are listed in the registry guide. Synthetic successful outputs exist only in explicit tests and benchmark code and cannot be silently returned by the production bootstrap.

## 14. Postman instructions

See ANALYSIS_ORCHESTRATION.md for full curl/Postman examples. Create a persistent READY profile first; POST raw JSON with modules/includeOptional/parameters to its analyses path and save data.analysisId. Start worker separately with the same database/approved registry. GET status/modules/results/events (no request body); POST cancel/retry. SSE can be watched with curl -N and Last-Event-ID. Default production unavailable modules should end FAILED with explicit skips, not fabricated success. An unavailable-handler failure is not retry-eligible until a compatible real implementation and new independent run are configured.

## 15. Remaining limits / Phase 6 blockers

- No agreed compatible production analytical adapters or ML HTTP clients; all defaults remain unavailable.
- Module/data/model compatibility relies on owners declaring version changes. No scientific calibration or clinical validity is established by readiness/contract checks.
- No external computation termination guarantee; expired/uncertain work requires operator review and quiescence. No blind automatic recovery/replay.
- No global multi-process memory/connection admission policy; JSON reconstruction/validation can block the event loop, and large profiles have measured high cumulative RSS.
- Event retention is manual/no TTL; slow-client replay is bounded and may require resynchronization. Network/DB stalls are not hard real-time progress guarantees. Long production soak/backpressure stress and controlled database fault injection remain future reliability validation; disconnect/replay and stored-integrity tests do not prove every network-failure interleaving.
- No authentication/RBAC/deployment controls: controlled local synthetic/public data only. No Phase 7 report aggregation, Phase 8 deployment or new scientific algorithms.
- No changes were committed or pushed. Existing Phase 2 uncommitted work remains alongside this implementation. Stop after Phases 3–5.
