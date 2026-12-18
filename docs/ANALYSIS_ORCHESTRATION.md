# Phases 3–5 analysis infrastructure

This milestone adds analysis run management, a MongoDB-backed worker queue, a dependency-aware scheduler, validated result storage and SSE. It does **not** supply scientific algorithms, new external integrations, ML HTTP clients or a consolidated oncology report. All default analytical handlers are explicitly unavailable until owner-approved adapters are registered. Use controlled local synthetic/public research data only: authentication and authorization remain unimplemented.

## Startup and configuration

```sh
cd backend
npm start              # Express API and analysis worker, same MongoDB configuration
npm run worker         # optional: start only the worker when managing processes separately
npm test
npm run smoke:analysis
npm run benchmark:orchestration  # disposable DB and explicit synthetic handlers only
```

`.env` is preserved; `.env.example` lists the new defaults. No API request waits for analytical execution to finish. The default worker never registers synthetic helpers. No Redis/BullMQ, change-stream requirement or automatic Phase 6 ML adapter is introduced.

| Setting | Default | Meaning |
|---|---:|---|
| ANALYSIS_WORKER_POLL_INTERVAL_MS | 1000 | Mongo queue polling |
| ANALYSIS_WORKER_CONCURRENCY | 1 | active runs per worker process, max env setting 4 |
| ANALYSIS_MODULE_CONCURRENCY | 2 | simultaneous modules per run, max 4 |
| ANALYSIS_MODULE_TIMEOUT_MS | 120000 | default cooperative execution timeout |
| ANALYSIS_MODULE_MAX_ATTEMPTS | 2 | cap on declared idempotent handler attempts, max 5 |
| ANALYSIS_WORKER_HEARTBEAT_MS | 5000 | ownership renewal/check interval |
| ANALYSIS_WORKER_LEASE_MS | 30000 | lease lifetime; at least three heartbeats |
| ANALYSIS_SSE_HEARTBEAT_MS | 15000 | idle heartbeat comments |
| ANALYSIS_SSE_POLL_INTERVAL_MS | 1000 | event polling per stream |
| ANALYSIS_REPLAY_LIMIT | 500 | events per database batch, max 1000 |
| ANALYSIS_ARTIFACT_MAX_BYTES | 33554432 | reconstructed module result size |
| ANALYSIS_PROFILE_MAX_BYTES | 67108864 | canonical profile cap per active run |
| ANALYSIS_PROFILE_MAX_RECORDS | 50000 | combined mutation/CN cap per active run |

Environment byte caps cannot exceed 128 MiB; profile record cap cannot exceed 100,000. Other interval/timeouts are bounded by the Zod configuration. Trusted harness overrides are for measured tests, not request parameters. Phase 2 reconstruction ceilings apply too. The smaller worker profile defaults reflect observed 100k-record memory usage. When a registered pending handler needs it, the canonical profile is loaded once per run, frozen and shared across handlers. Runs with only unavailable handlers avoid the full reconstruction. Oversized profiles are explicitly skipped with UNSUPPORTED_CONFIGURATION, rather than misclassified as crashed scientific work. Dependency/result reconstruction is bounded, but large JSON validation/storage still allocates buffers. Multiple worker processes multiply memory use; no global memory admission controller or distributed concurrency quota is claimed.

## Models and authoritative state

`src/models/analysis.js` follows Phase 2's connection-scoped factory/index initialization. Startup initializes its indexes before API/worker use.

- **AnalysisRun / analysis_runs**: unique analysisId and dedupeKey, case/profile references, schemaVersion, pipelineVersion, canonical configuration/fingerprint, bounded plan/slots (<=11), status/progress/coverage, cancellation timestamp, worker lease, recovery flag, sanitized summaries, timestamps and bounded event outbox. Indexes support queued claims, profile/case lists, active case checks and expired leases.
- **AnalysisModuleRun / analysis_module_runs**: one document per actual execution attempt, unique attemptId and (analysisId,moduleId,attempt), version, dependencies, status, attempt/progress/stage fields, time/duration, artifact reference, sanitized errors and retry eligibility. The run's bounded slots are the authoritative current module projection; attempt rows preserve history. Skipped unexecuted modules have slots but no fabricated execution attempt. Provider progress is persisted in current slots; attempt rows retain execution start/final snapshots rather than every intermediate tick.
- **AnalysisArtifact / analysis_artifacts**: bounded HEADER and base64 CHUNK documents, unique (artifactId,ordinal), indexed run/module/attempt, schema/module versions, content length/hash/chunk count, model/dataset metadata and validation status. Full provenance/assumptions live in the validated payload; the header contains bounded metadata. Version-header metadata is limited to 8 KiB.
- **AnalysisEvent / analysis_events**: one bounded event per unique (analysisId,sequence), event type/module/sanitized payload/timestamp. Ordering/publication details are in ANALYSIS_EVENTS.md.

The run document is the authority for whether an artifact is publishable. Chunk/header existence by itself does not expose a result. Slots and outbox are bounded control metadata, not unbounded scientific data arrays. All write schemas use majority+journaled concerns and preserve required empty metadata. Internal field names avoid Mongoose's reserved errors pathname; public errors remain standardized.

## State machine and scheduling

Creation requires a READY profile, v1 schema and ACTIVE associated case. It takes Phase 2's short case control lease around run creation. Archival takes the same lease and rejects QUEUED/RUNNING analyses. Thus creation cannot race past an acknowledged archival. An ambiguous network outcome during creation retains the case lease for operator review rather than releasing it before an uncertain insert resolves. Historical runs/results are never deleted by archival.

Normal transitions: QUEUED → RUNNING → COMPLETED / PARTIALLY_COMPLETED / FAILED; queued cancellation is immediate CANCELLED; running cancellation sets a request timestamp and later finalizes CANCELLED. Terminal runs cannot be modified by stale worker state updates. Module transitions are PENDING → RUNNING/SKIPPED/CANCELLED; RUNNING → progress/COMPLETED/FAILED/CANCELLED; a failed idempotent attempt can start only the next attempt. COMPLETED/SKIPPED attempts cannot be overwritten as successful by late work.

The DAG resolves hard prerequisites, selected optional prerequisites, topological order and parallel-ready groups. Hard dependency failure skips dependents with DEPENDENCY_FAILURE; optional dependency failure permits execution if handler readiness allows it. Unrelated modules continue. Handler availability, version, canonical inputs and readiness are checked before execution. See ANALYSIS_MODULE_REGISTRY.md for actual mapping/owners and why annotation need not precede signatures.

Ordinary terminal derivation:

- All resolved modules COMPLETED → COMPLETED.
- At least one COMPLETED and at least one failed/skipped → PARTIALLY_COMPLETED.
- No successful modules → FAILED.
- Finalized cancellation → CANCELLED, preserving completed artifacts.

The implementation is conservative even for optional skipped modules: a mixed outcome is partial, not all-success. Expired abandoned runs become FAILED with requiresRecovery even when validated partial artifacts remain; they remain retrievable. No unavailable mandatory module can produce a COMPLETED run.

Execution progress is weighted completion/activity, not scientific success. Terminal failed/skipped/cancelled work counts as resolved activity, so execution may reach 100 while successfulCoverage is 0 or 50. These fields are always separate. Providers may report indeterminate percentage null. No time-based interpolation is generated. Attempt retries reset that attempt's activity; progress within one attempt does not regress.

## Claiming, leases and shutdown

The worker atomically findOneAndUpdates an oldest QUEUED run to RUNNING with a random worker/lease token. Multiple processes cannot claim the same queued document. Per-process polling is serialized and active-run/module concurrency is bounded. Heartbeats renew only matching live RUNNING leases, and cancellation checks abort local handler signals. Ownership is checked by token, RUNNING state, expiry and cancellation condition on every authoritative module/progress/publication transition.

State mutations use sequence compare-and-swap in the same run document. Recovery uses the old token plus an expired-lease guard, so a renewed lease cannot be silently overwritten. Database exceptions can leave work abandoned; no caller assumes a successful update after an ambiguous acknowledgement. A late handler may continue computing, but cannot publish against an expired/changed/cancelled authority.

SIGINT/SIGTERM stops new claims and drains active runs. The worker entrypoint allows ten seconds before forced process exit; abandoned work then follows lease recovery. This does not claim external computations have stopped. Default handlers have no external side effects because none are registered. Active worker leases/queue summaries can be inspected at GET `/api/v1/analysis/worker-health`; idle worker liveness is explicitly unknown, not reported falsely healthy. Logs contain generated analysis/module correlation IDs, durations and safe error codes, never mutation profiles, payloads, sample IDs or raw provider exceptions.

## Artifacts and validation

Handlers return typed COMPLETED ModuleResult. Canonical Node validation checks the complete result and module/analysis/version identities before storage. JSON is capped, SHA-256 hashed, split into 256 KiB binary chunks encoded as base64, and stored with bounded header metadata. Stored chunks are reconstructed and validated again before the run slot conditionally publishes artifactId. Counts/hash/size/schema checks protect reads. Missing or corrupt chunks fail retrieval rather than exposing a partial graph/trajectory/annotation array. The full payload preserves provenance, warnings, assumptions and model/dataset versions.

Unpublished chunks from cancellation, network ambiguity or interrupted publication remain non-authoritative. The trusted service exposes `cleanupUnpublished({before,confirmQuiescent:true})`, examining at most 1000 old candidate documents per invocation, grouping artifact IDs, and deleting only unreferenced artifacts whose parent run is terminal. Stop old writers first; repeat for larger backlogs. No public destructive cleanup route or automatic TTL is enabled. Authoritative old artifacts reused by retry runs are retained. Manually tampering with storage is outside integrity guarantees; the hash is an integrity check, not a cryptographic signature.

## Retries, cancellation and recovery

Automatic retry requires an explicit ExecutionFailure retryable flag **and** registry idempotent=true. Raw errors/invalid contracts/configuration/missing inputs/cancellation are permanent by default. Attempts are capped by handler and environment policies with bounded exponential backoff (100 ms base, <=5 s). Each attempt has a new ID/history row. Timeout races AbortSignal and the handler promise; late completion is ignored and fenced. Abort does not prove external termination.

Manual POST retry creates a **new linked analysis**, never rewrites terminal history. It requires eligible failed modules and exact plan/module-version compatibility. Independent successful artifacts are referenced with reusedFrom; their original result analysisId/provenance is preserved. All failed/skipped modules and transitive hard/selected-optional descendants are rerun, so a prior downstream result cannot survive an upstream change silently. Reused slots are explicitly marked, with attempt 0 in the new run and source history accessible through retryOf/reusedFrom. A database partial unique retryOf index permits one linked child per parent. Repeated default retry submissions return that child; conflicting explicit keys cannot create a second child. Retry a failed child to extend the lineage, or create an intentional independent analysis. If resource/model versions change, register a new moduleVersion and create an independent analysis instead. No silent cross-version reuse occurs by design; version declarations remain the owner's responsibility.

POST cancel of a queued run immediately finalizes slots/run. A running run retains RUNNING with cancellationRequestedAt until the worker aborts active signals and finalizes; no new module is started after the check observes cancellation. Completed artifacts remain retrievable. Terminal completed/failed runs reject cancellation/retry unless the retry rules permit a new child. Retry of explicit cancellation is rejected.

Expired worker leases are **not automatically requeued**. Worker polling fences them to FAILED/requiresRecovery (or CANCELLED if cancellation was requested), preserving successful artifacts. This conservative policy avoids rerunning scientific workloads whose external completion/side effects are uncertain.

Operator procedure:

1. Stop the old worker and verify external work is quiescent. Inspect run/module/result state and database connectivity.
2. Run `npm run recover:analyses` to fence expired runs. It does not create scientific jobs.
3. `npm run recover:analyses -- analysis:UUID --external-work-quiescent` acknowledges a reviewed recovery. Only matching registered idempotent module versions become retry-eligible; default unregistered production modules will not be eligible.
4. With the same approved API/worker registry, POST linked retry; otherwise create an independent run with new versions/configuration.
5. For a retained **case** control lease from uncertain creation, stop all API/persistence writers, verify the idempotent run outcome, then use the documented Phase 2 quiescent lease recovery procedure. Never release a live writer's lease based solely on time.

There is no automatic arbitrary scientific workload replay, external termination guarantee, transaction fallback, master report or Phase 6 HTTP client.

## APIs and Postman

All JSON routes use success/error/requestId envelopes. SSE is the exception. List routes use existing bounded page/limit conventions (default 25, max100); results list artifact links, not all result bodies at once. A single result is capped by ANALYSIS_ARTIFACT_MAX_BYTES. Full report aggregation remains Phase 7.

```sh
# Use an existing READY persistent profile, not a stateless-only profile ID.
PROFILE_ID='profile:YOUR_UUID'
curl -X POST "http://localhost:8000/api/v1/profiles/$PROFILE_ID/analyses" \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: synthetic-run-001' \
  -d '{"modules":["annotations","signatures"],"includeOptional":false,"parameters":{}}'
# Save data.analysisId. Default production registry will explicitly skip unavailable modules.
ANALYSIS_ID='analysis:YOUR_UUID'
curl "http://localhost:8000/api/v1/analyses/$ANALYSIS_ID/status"
curl -N "http://localhost:8000/api/v1/analyses/$ANALYSIS_ID/events"
curl "http://localhost:8000/api/v1/analyses/$ANALYSIS_ID/modules"
curl "http://localhost:8000/api/v1/analyses/$ANALYSIS_ID/results"
curl -X POST "http://localhost:8000/api/v1/analyses/$ANALYSIS_ID/cancel"
```

Other routes: GET `/profiles/:profileId/analyses`; GET `/analyses/:analysisId`; GET `/analyses/:analysisId/modules/:moduleId`; GET `/analyses/:analysisId/results/:moduleId`; POST `/analyses/:analysisId/retry`; GET `/analysis/modules`. Prefix all with `/api/v1`. Idempotency-Key is a global opaque ASCII token (1..100 characters); the same key with different configuration is 409. Without a key the canonical fingerprint deduplicates the same submission even after terminal completion. Set independentRerun=true without a reused key for an intentional new run.

In Postman, create analysis using POST/raw JSON and save data.analysisId. Status/results/modules/events are **GET**, cancellation/retry are **POST**. Use no request body on GET. A queued/running cancel returns HTTP202 but inspect status to distinguish request from finalized cancellation. Retry returns202 with a new linked ID when eligible; unavailable/permanent/cancelled outcomes correctly return409. In the default production registry, expect unavailable-module FAILED outcomes rather than fabricated clinical results. Scientific success tests use explicit isolated synthetic harnesses only.

## Phase 6/7 production adapters

Both API and worker call the same productionRegistry factory. Real registered handlers cover annotations, bounded pathways, clonality+phylogeny, resistance (unknown without matched assays), explicit hypothetical simulation, clinical evidence, merged graph, and research-only profile-to-cohort comparison. Cohort comparison requires imported public cohort data and usable gene symbols; prediction and explainability remain unregistered. Signature registration additionally requires explicit `SIGNATURE_ML_ENABLED=true`, then checks live service/reference/input readiness.

Resource authorization occurs at the HTTP boundary and follows immutable case ownership; internal workers retain trusted direct services. Retry dependency artifacts are projected to the current analysis identity before strict ML requests, while original published artifacts remain immutable. Progress callbacks, deadlines, heartbeats, cancellation, bounded artifact storage and durable SSE remain authoritative. New adapters do not add automatic retries to computational POSTs.

`POST /analyses/:id/simulations` creates an independent durable analysis with parentAnalysisId, its own configuration/status/events/artifacts. It reruns the real clonal/resistance prerequisites rather than assigning overlapping CCF as exclusive populations. The caller supplies explicit disjoint initial fractions and hypothetical/empirical parameters. Existing result routes retrieve the scenario's SimulationResult; no treatment recommendation is produced.
