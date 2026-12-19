# Phase 2 persistence and case management

This unauthenticated research API is for controlled local development with synthetic or appropriately public data. It has no authentication, authorization, retention policy or access audit controls and is **not suitable for real patient genomic information**. Use pseudonymous labels/notes only; the schema does not request names, contact information or addresses. Do not place identifying details in free text or metadata.

## Architecture and collections

`src/models/persistence.js` defines internal Mongoose models independently of the unchanged JSON Schema exchange contracts. Model names are prefixed internally to avoid teammate collisions. Model factories accept a Mongoose connection, allowing isolated testing without switching the application's default connection.

| Collection | Contents | Indexes |
|---|---|---|
| research_cases | UUID public caseId, displayLabel (1–120 chars), nullable cancerType/researchNotes (notes <=2000), ACTIVE/ARCHIVED, bounded importLease, timestamps | unique caseId; status + createdAt + caseId |
| mutation_profiles | UUID profileId, caseId, unique import fingerprint, source hashes, configuration fingerprint, version/build, single-sample metadata, source files, canonical quality/warnings, bounded quality/readiness, counts, expected canonical bytes, WRITING/READY/FAILED, cleanup flag, writer token, timestamps | unique profileId; unique fingerprint; caseId + status + createdAt + profileId; status + updatedAt |
| mutations | profileId/caseId, mutationId, ordinal, indexed projections, intact NormalizedMutation payload | unique profileId + mutationId; unique profileId + ordinal; profileId + chromosome + position + ordinal; profileId + gene + ordinal; profileId + variantType + ordinal |
| copy_number_segments | profileId, ordinal, sample/coordinates, intact CopyNumberSegment payload | unique profileId + ordinal |
| profile_artifacts | profileId, kind, ordinal, bounded payload arrays for provenance, diagnostics and auxiliary sidecars | unique profileId + kind + ordinal |

Mutation identity is unique **within a profile**, not globally. Ordinals preserve insertion/source order after Phase 1 deduplication. CN records cannot be associated across profiles. Every exchange record retains explicit nulls; Mongoose minimization is disabled to preserve empty required metadata objects. Models do not normalize, infer biology or perform external calls.

No raw source files are retained. SHA-256 hashes identify uploaded bytes. Mutation/CN records are separate collections; provenance is split into <=512 KiB chunks. Metadata combined must be <1 MiB; a canonical record must be <1 MiB; one artifact item must be <=512 KiB. Failures reject oversized input rather than silently truncating it. Profile documents do not contain mutation/CN/provenance arrays. JSON Schema remains the boundary validator; internal Mixed payload fields preserve complete closed-contract values without a competing biological schema.

Existing app startup connects to MongoDB and initializes indexes before listening, including database-level fingerprint uniqueness. A database account must have index-creation privileges (or indexes must be provisioned by an operator). Do not run bulk imports before indexes exist when using the service factory directly: call initializePersistence(models).

## Staged-write consistency

This phase deliberately uses the same staged protocol on standalone and replica-set MongoDB. It does not open transactions or fall back after transaction errors. Large bounded ingestion writes and standalone compatibility make a gated immutable-publication strategy appropriate here. Schema write concern is majority with journaling; reads use the normal primary preference. This is not a multi-document transactional snapshot of WRITING data; the public status gate is the consistency boundary.

1. Verify an ACTIVE case and normalize with the **existing** Phase 1 service. No changes were made to stateless normalization.
2. Validate the canonical MutationProfile and enforce bounded internal document sizes.
3. Atomically acquire the case's importLease only while ACTIVE and unlocked. One persistent writer per case prevents races with archival. Different cases may import concurrently.
4. Resolve an equivalent fingerprint. An existing READY profile returns `{ duplicate: true }` without overwriting data. FAILED profiles may be retried only after cleanupComplete; their failed header is removed under the case lease before a new profile is reserved. An unresolved WRITING/FAILED import returns a retry/recovery error.
5. Reserve a new UUID profile in WRITING. Insert records using insertMany in batches of 500 (configurable 1–1000), then CN records and artifacts. The UUID is retained even if create acknowledgement is lost.
6. Verify exact mutation, CN and artifact document counts. Publish with a conditional WRITING + writerToken update to READY. Only READY is returned by every normal profile/list/mutation/sidecar/reconstruction API.
7. Release the case lease. READY records are immutable through this API.

Known write failures transition to FAILED and trigger compensating deletes scoped strictly to that profile, then cleanupComplete. Partially inserted ordered batches are included in cleanup. If cleanup fails, the profile stays unavailable and requires recovery. Network/selection/write-concern/pool errors, or errors during publication, have potentially uncertain outcomes: the writer lease is retained and no blind destructive cleanup/retry is performed. The profile may ultimately be READY; inspect it after reconnecting and recover quiescently. There is no uncertain-transaction fallback because no transaction is attempted.

Concurrent equivalent uploads can return 409 SERVICE_UNAVAILABLE while a case writer is active. After the writer completes, retry returns the same READY profile and duplicate=true. The unique database fingerprint provides an additional safeguard. The lock serializes different uploads to the same case too; it is not a throughput scheduler. Error codes reuse the existing ErrorCode contract (409 uses SERVICE_UNAVAILABLE rather than introducing a new incompatible enum).

## Fingerprint

A stable recursively key-sorted SHA-256 includes caseId, mutation source hash, optional CN source hash and configuration fingerprint. Configuration includes resolved canonical single-sample metadata, selected sample, resolved build and ingestion version (`ingestion-1`). These are all currently exposed normalization options that affect retained canonical values. Input limits affect acceptance, not variant interpretation, and are excluded. Original upload filename and requestId are excluded. A different sample, metadata/purity/time point, assembly, CN file or ingestion version creates a distinct import. Reordered JSON metadata keys do not. Compressed/uncompressed files have different byte hashes and are separate uploads even when variant identities agree. Future normalization semantics must bump ingestionVersion and fingerprint relevant options.

## Recovery (operator only)

No worker, HTTP recovery endpoint, TTL deletion or automatic lease stealing is implemented. An old timestamp alone does not prove the writer stopped. **Stop all instances that can persist profiles before recovery.** Choose a cutoff older than the stopped work, at least one minute in the past:

```sh
cd backend
npm run recover:imports -- --writers-stopped --before 2026-12-18T00:00:00Z
```

The script loads the existing backend environment and never drops a database. It releases old case leases, preserves READY profiles, marks stale WRITING imports FAILED, deletes only their associated records/artifacts, and marks failed cleanup complete. It also cleans stale incomplete FAILED/WRITING headers that have lost their lease. Case leases with no profile (crash before reservation) are released. Re-run safely after correcting connectivity; then restart writers and retry the upload. The acknowledgement flag is an operator assertion, not proof of quiescence. Do not invoke recovery with live writers; late writes could race compensation. No TTL should independently delete profile headers or locks.

## Public IDs, cases and API

Public IDs are `case:<UUID>` and `profile:<UUID>`. They are distinct from Mongo ObjectIds and Phase 1's content-derived exchange profile IDs. Persistent reconstruction uses the persistent public profile ID; all mutation IDs, payloads, order, sample/case identity, schema version and source metadata remain intact. Existing stateless IDs/contracts are unchanged.

Case editable fields: displayLabel, cancerType, researchNotes. PATCH rejects all other fields including IDs/status. DELETE archives, never cascades. Normal listing defaults ACTIVE; query `status=ARCHIVED` to list archived cases. Archived metadata/profiles remain readable; no new imports are accepted. Archive returns 409 if a case import lease exists. No public reactivation or permanent delete endpoint is included.

| Method | Route | Behavior |
|---|---|---|
| POST | /api/v1/cases | Create pseudonymous case, HTTP 201 |
| GET | /api/v1/cases | Filtered case summaries and pagination |
| GET/PATCH/DELETE | /api/v1/cases/:caseId | Get with READY profileCount / edit / archive |
| POST | /api/v1/cases/:caseId/profiles | Existing multipart file, copyNumber, options; HTTP 201 new, 200 duplicate |
| GET | /api/v1/cases/:caseId/profiles | READY summaries, no mutation arrays |
| GET | /api/v1/profiles/:profileId | READY header, sample metadata, source files, warnings |
| GET | /api/v1/profiles/:profileId/mutations | Filtered/paginated canonical mutation records |
| GET | /api/v1/profiles/:profileId/copy-number-segments | Paginated canonical segments |
| GET | /api/v1/profiles/:profileId/quality | Ingestion quality, diagnostics and canonical quality/warnings |
| GET | /api/v1/profiles/:profileId/readiness | Actual input-readiness map, not executed results |
| GET | /api/v1/profiles/:profileId/provenance | Paginated chunks `{chunk, records}` |

Use the same success/error envelopes and X-Request-ID as existing APIs. Malformed queries are 400 VALIDATION_ERROR, invalid semantic input 422, missing case/READY profile 404, archive/import contention 409. Never expose raw driver errors or genomic values in logs. Existing health, stateless ingestion and teammate modules are preserved.

Pagination is bounded offset pagination: page=1..10000, limit=1..100, defaults 1/25. Responses contain `items` and `pagination: {page,limit,total}`. Case sorting allowlist: createdAt, -createdAt, displayLabel, -displayLabel (default -createdAt), with caseId tie-breaker. Cases support exact cancerType and status. Profile lists sort createdAt descending then profileId. Mutations and segments sort unique immutable ordinal; provenance sorts chunk ordinal. Stable ordering is deterministic but offset lists may shift under new case/profile inserts. Cursor pagination for future much larger datasets is deferred; no arbitrary MongoDB query/sort is accepted.

Mutation filters: exact gene, canonical chromosome, variantType (SBS/MNV/INS/DEL/COMPLEX), minVaf/maxVaf in [0,1], positive start/end inclusive **start-position** range, hasVaf=true/false and hasCopyNumber=true/false. Null is distinct from zero. Contradictory null/range constraints and operator/object/unknown query fields are rejected. VAF/CN filters are profile-scoped residual scans rather than additional indexes to limit ingestion write overhead. Queries with deep offsets or totals can cost more; no unmeasured scalability guarantee is made.

## Curl / Postman walkthrough

Use controlled synthetic data. Start the existing server normally with an available port and configured MongoDB; examples use localhost:5000.

```sh
curl -X POST http://localhost:5000/api/v1/cases -H 'Content-Type: application/json' \
  -d '{"displayLabel":"Synthetic research case","cancerType":"SYNTHETIC","researchNotes":"Development only"}'
# Copy data.caseId into CASE_ID below.
CASE_ID='case:replace-with-returned-uuid'
curl -X POST "http://localhost:5000/api/v1/cases/$CASE_ID/profiles" \
  -F 'file=@backend/tests/fixtures/ingestion/standard.vcf' \
  -F 'copyNumber=@backend/tests/fixtures/ingestion/segments.csv' \
  -F 'options={"selectedSample":"SYNTHETIC_T","genomeBuild":"GRCh38","metadata":{"tumourPurity":0.7}}'
# Copy data.profile.profileId; repeat the same POST to observe duplicate=true.
PROFILE_ID='profile:replace-with-returned-uuid'
curl "http://localhost:5000/api/v1/profiles/$PROFILE_ID/mutations?limit=25&hasVaf=true&minVaf=0.1"
curl "http://localhost:5000/api/v1/profiles/$PROFILE_ID/provenance?limit=1"
curl -X PATCH "http://localhost:5000/api/v1/cases/$CASE_ID" -H 'Content-Type: application/json' -d '{"researchNotes":"Synthetic review complete"}'
curl -X DELETE "http://localhost:5000/api/v1/cases/$CASE_ID"
```

In Postman, create baseUrl/caseId/profileId variables. Create case with raw JSON; save response data.caseId. For profile POST choose Body→form-data, set file/copyNumber types to File and options type to Text with JSON. Do not manually set multipart Content-Type (Postman sets the boundary). Save data.profile.profileId, exercise GET filters, repeat import, PATCH then DELETE, then verify a new import is rejected and archived listings include the case. No auth tab configuration is needed for this local-only phase.

## Internal reconstruction and limits

```js
import { persistenceModels, initializePersistence } from './backend/src/models/persistence.js';
import { profileService } from './backend/src/modules/profiles/profiles.service.js';
const models = persistenceModels(connection);
await initializePersistence(models);
const service = profileService(models);
const canonical = await service.getCanonicalMutationProfile(profileId,
  { maxRecords: 100000, maxBytes: 128 * 1024 * 1024 });
```

Reconstruction is internal only, not an HTTP whole-profile endpoint. It verifies READY and expected mutation+segment counts, fetches ordinal order, assembles Phase 0 MutationProfile and validates with the unchanged Node contract helper. It prechecks stored count/size estimates and verifies actual serialized size. Sample metadata and canonical quality remain intact; quality/readiness/provenance stay sidecars. Teammates may validate the reconstructed payload with the same Python helper. No ML calls or orchestrator exists.

Defaults: PERSISTENCE_BATCH_SIZE=500; PROFILE_RECONSTRUCT_MAX_RECORDS=100000 (mutations + CN segments combined, configurable to <=200000); PROFILE_RECONSTRUCT_MAX_BYTES=134217728. Trusted caller options can lower these limits, not raise the configured ceiling. Phase 1 upload/normalization limits continue to apply. Large provenance-rich inputs may need splitting or trusted batch normalization overrides; the public upload route retains existing default ingestion output bounds even though persistence returns only a summary.

## Tests and benchmarks

`npm test` starts a disposable **real standalone mongod**, using mongodb-memory-server and a fresh independent Mongoose connection. The test harness ignores MONGODB_URI and does not load .env, never mutates/drops the primary application database, and removes its own temporary instance at teardown. First use may download a mongod binary; cached binaries allow subsequent offline runs. Existing app/contract tests remain independently database-free; all suites run in the normal command. Python contract compatibility tests require the validators described in contracts/README.md.

`npm run benchmark:persistence` creates its own disposable mongod with indexes, generates 1k/10k/100k unique synthetic VCFs, measures normalization, persistence, mutation-batch insertion, first-page retrieval and canonical reconstruction, and asserts actual counts. Only that temporary server is stopped/removed. The application DB is never used. RSS is cumulative Node-process peak (includes earlier workloads, excludes mongod's separate RSS). There is no concurrency or remote-network throughput claim. Rerun the benchmark command to record measurements for the current environment.

Remaining limits: per-case serialization, bounded in-memory normalization/reconstruction, offset pagination and totals, no auth/RBAC, no automatic stale recovery, no orphan repair while writers run, no transaction-based multi-document isolation, no retention/permanent deletion API, no database migration framework. READY snapshots are immutable and status-gated; manual database changes can violate invariants and reconstruction will reject detected corruption. Availability/durability still depend on deployment/network guarantees. Reference-aware indel limitations from Phase 1 remain unchanged.
