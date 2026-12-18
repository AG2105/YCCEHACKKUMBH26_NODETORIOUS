# Phase 2 implementation report

Phase 2 implements MongoDB persistence and pseudonymous case management. Shared contracts, stateless ingestion and teammate analytical modules were preserved. No commit or push was performed. No authentication, analysis runs, orchestration, ML clients, workers, frontend work or new scientific integrations were added.

## 1. Files created and modified

Created:

- `backend/src/models/persistence.js`: Case, MutationProfile, Mutation, CopyNumberSegment and ProfileArtifact model factory plus index initialization.
- `backend/src/modules/cases/cases.validation.js`, `cases.service.js`: strict allowlists, public ID validation, bounded list queries and case lifecycle.
- `backend/src/modules/profiles/persistence.errors.js`, `profiles.service.js`, `persistence.routes.js`: typed safe errors, staged writes, fingerprints, profile retrieval, canonical reconstruction and route registration.
- `backend/tests/persistence.test.js`, `backend/tests/helpers/isolatedMongo.js`: real isolated MongoDB tests and disposable harness.
- `backend/scripts/benchmark-persistence.js`, `smoke-persistence.js`, `recover-imports.js`.
- `docs/PERSISTENCE.md`, `docs/PHASE_2_REPORT.md`.

Modified backend app registration, database connection/index initialization, environment validator/example, central error handler, package/lockfile, and root/backend README. Existing `.env` was never overwritten. No teammate models/routes existed in the requested persistence directories; other team modules were not modified. Existing shared JSON schemas/fixtures are unchanged.

## 2. Dependencies and tooling

Added dev dependency `mongodb-memory-server` for a real disposable standalone mongod. No new runtime dependency. Existing Mongoose, Zod, Multer and contract validators were reused. New scripts: `smoke:persistence`, `benchmark:persistence`, `recover:imports`. Existing dev/start/test/lint/contract scripts remain configured.

## 3. Schemas and indexes

Five separate collections store case metadata, bounded profile headers, per-mutation payloads, per-segment payloads and bounded artifact chunks. There are no unbounded mutation/CN/provenance arrays in a MongoDB document. Profile and case references are public UUID-prefixed IDs; mutation IDs are preserved and unique only per profile. Ordinals preserve order. Nullable values and empty metadata objects survive round trips (Mongoose minimization disabled).

Unique indexes cover caseId, profileId, import fingerprint, profile+mutation identity, profile+ordinal for mutations/segments and profile+artifact kind+ordinal. Compound indexes support case/status lists, profile chromosome/position/gene/type filters and stale profile detection. VAF/CN presence filters use scoped scans to avoid extra bulk-write indexes. Full fields/indexes are listed in PERSISTENCE.md.

## 4. Persistence strategy

Uses explicit staged writes for standalone and replica-set deployments rather than assuming transactions are available or attempting unsafe fallbacks. Schema write concern is majority+journaled. Startup waits for index initialization before listening.

A per-case atomic lease serializes imports and prevents archival while a writer is active. After canonical validation, a WRITING header reserves a unique fingerprint; mutations/CN/artifacts insert in bounded batches. Exact stored counts are checked before conditional READY publication. All ordinary profile APIs and reconstruction require READY. Known failures become FAILED with profile-scoped compensating cleanup; retries require cleanupComplete. No partially written profile is reported complete.

Potentially uncertain network/write-concern/publication outcomes retain the lease and require quiescent recovery. No blind cleanup/retry follows an uncertain commit-style acknowledgement. No actual database transaction is opened. The recovery service/CLI preserves READY profiles, cleans old WRITING/FAILED data and releases stale leases only after the operator asserts all writers are stopped. There is no automatic lease expiry or worker. These limitations and procedures are documented explicitly.

## 5. API endpoints

Case create/list/get/update/archive at POST/GET `/api/v1/cases` and GET/PATCH/DELETE `/api/v1/cases/:caseId`. DELETE archives without deleting associated data; ACTIVE is the default list filter. Notes/label/cancer type are the only editable fields. Unknown/immutable fields are rejected; PATCH preserves omitted nullable values.

POST/GET `/api/v1/cases/:caseId/profiles` persist/list profiles. Multipart upload conventions match Phase 1 (file, optional copyNumber, options JSON) with the same temporary cleanup and limits. New imports return HTTP 201 summaries, equivalent READY imports HTTP 200 with duplicate=true. No mutation array is returned on upload.

GET `/api/v1/profiles/:profileId` and subroutes `/mutations`, `/copy-number-segments`, `/quality`, `/readiness`, `/provenance` provide bounded profile-scoped retrieval. Provenance paginates chunks. Strict gene/chromosome/type/VAF/coordinate/null filters prevent operator injection. Lists use bounded offset pagination, deterministic tie-breakers/ordinals and total counts. Canonical whole-profile reconstruction is internal only and applies configured count/byte limits plus unchanged contract validation.

Legacy/versioned health, Phase 1 stateless endpoints and team module files are preserved. Error responses are sanitized and use the established envelope/code enumeration.

## 6. Duplicate and failure behavior

Fingerprint includes case, mutation byte hash, optional CN byte hash, key-sorted selected sample/assembly/canonical metadata and ingestion version. Case lease + database unique fingerprint guard concurrency. Same source with different samples, purity, metadata or CN remains distinct. Existing profiles are never overwritten automatically.

Tests inject partial batches, mismatched counts and uncertain network outcomes. They verify failure gating, scoped cleanup, retry, archival contention, stale leases/orphaned WRITING headers and concurrent equivalent imports. Recovery is operator-only; misuse with live writers is unsafe and explicitly prohibited. Ambiguous outcomes can require reconnecting and inspecting status before recovery, not an automatic retry.

## 7. Validation results

- Baseline regression: 131 tests passed; lint and 28-schema/66-fixture validation passed before persistence changes.
- Final tests: **149 tests passed**, including 18 persistence/database/API tests. All database tests run on a disposable real standalone mongod with its own Mongoose connection, never the application database.
- `npm run lint`: passed.
- `npm run validate:contracts`: unchanged 28 schemas and 66 fixtures passed.
- `python3 contracts/python/validate.py`: passed.
- A reconstructed persisted VCF profile with CN was validated independently by the Python helper in the test suite. Null VAF/CN and source-record provenance were checked.
- Isolated live HTTP/database smoke script exercises health, case creation, multipart persistent upload, retrieval, canonical reconstruction and archival.
- `git diff --check`: passed; `.env` remains ignored and unmodified.

The first MongoDB round-trip test detected omitted empty metadata objects from Mongoose's default minimization; models now retain them. PATCH validation was also checked for omitted-field defaults and corrected so editing a label cannot clear cancerType/notes.

## 8. Measured persistence benchmark

Executed on Node 22.23.2 using the isolated standalone mongod with all indexes initialized and synthetic single-sample unique SBS VCFs. Counts were read from MongoDB and verified after every READY import; reconstruction also verified exact counts. All temporary benchmark data belonged to the disposable server, which was stopped and removed afterward. No primary database or user records were touched.

| Records | Normalize ms | Persist ms | Mutation batches ms | Mutation insert records/s | First 100 records ms | Reconstruct ms | Verified stored | Peak Node RSS MiB |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 38 | 118 | 90 | 11,125 | 7 | 32 | 1,000 | 169 |
| 10,000 | 132 | 494 | 426 | 23,489 | 3 | 104 | 10,000 | 287 |
| 100,000 | 937 | 4,391 | 3,747 | 26,691 | 24 | 1,048 | 100,000 | 798 |

Mutation batch timing includes Mongoose validation, batching and database insertion, separate from artifacts/count checks/publication. Throughput uses unrounded elapsed time. RSS is process.resourceUsage's cumulative peak across workloads, includes input generation/normalization/reconstruction and excludes the separate mongod process. These are local serial service timings, not remote Atlas/concurrent throughput guarantees. Batch size is 500. Benchmark uses a trusted 256 MiB normalization-output override; HTTP retains the Phase 1 default 64 MiB limit. The default reconstruction ceiling is 100,000 combined mutation+segment records / 128 MiB; trusted options can lower it. No larger cases or clinical cohorts were benchmarked.

## 9. Postman and team handoff

PERSISTENCE.md contains full curl and Postman instructions: create a synthetic case with raw JSON; save data.caseId; POST form-data file/copyNumber/options to its profile route; save data.profile.profileId; repeat for duplicate=true; query filtered/paged mutations and sidecars; PATCH notes; DELETE to archive; verify imports are refused and `status=ARCHIVED` listing includes it. Postman must set multipart boundary automatically.

Anuj, Param, Vedansh and Nisarg may call the internal profileService.getCanonicalMutationProfile with explicit resource limits and validate with existing Node/Python helpers. Mutation IDs/order, sample identity, source hashes, nullable measurements, canonical quality/warnings and CN payloads are preserved. Readiness/provenance remain separate; persistently stored data does not remove Phase 1 reference-FASTA/left-alignment limitations or imply any analytical result.

## 10. Limitations and blockers

No unresolved functional blocker in the tested local isolated environment. This unauthenticated application is limited to controlled development with synthetic/public research data; it is not suitable for deployment with real patient genomic information.

Remaining limits: one writer per case, bounded in-memory normalization/reconstruction, offset pagination and count scans, no automatic stale recovery, no global memory admission control, no auth/RBAC/retention policy, no multi-document transaction isolation, no permanent deletion API or migration framework, and no production/Atlas deployment benchmark. First test execution may require a mongod binary download; Python contract tests require jsonschema/referencing. Storage/availability remain dependent on MongoDB permissions, indexes and network/durability configuration. Manual DB edits can violate invariants; reconstruction detects contract/count corruption but is not a forensic integrity proof.

Phase 2 stops here. No orchestration or subsequent phase was started; no changes were committed or pushed.
