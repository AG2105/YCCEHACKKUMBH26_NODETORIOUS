# Integrated clinical evidence pipeline

The pipeline loads the exact stored profile, obtains cancer context from its associated case, enriches missing gene/protein annotations with Vedansh's Ensembl service, and projects the result into Nisarg's CIViC contract. It processes all mutations rather than the first page of a list endpoint. Groups above 50 mutations are chunked for evidence lookup. Annotation and evidence records never overwrite the original ingestion records.

## Postman: immediate result

Start the backend normally (`npm start`, MongoDB required). With your current PORT=8000:

1. Create a case: `POST http://localhost:8000/api/v1/cases` with JSON `{"displayLabel":"Research test","cancerType":"lung adenocarcinoma"}`.
2. Upload: `POST http://localhost:8000/api/v1/cases/<caseId>/profiles`, Body → form-data, field `file` as File, choose a permitted MAF/VCF. Retain the returned `data.profile.profileId`.
3. Run: `POST http://localhost:8000/api/v1/profiles/<profileId>/clinical-evidence`, no body required. Do not send the ingestion response or guess protein changes.

Response data includes caseId, profileId, cancerType, annotationResults, per-mutation results, unresolved gene annotations, clinicalEvidence, and graph. This detailed synchronous endpoint does not save results; use the queued API below for durable evidence artifacts. Large live requests may take time; reference caches and configured offline snapshots are supported by the same evidence service.

Status is `complete` for fully processed lookups, `partial` if some annotations/provider results are unavailable, or `unavailable` if none could be evaluated. HTTP is 503 for wholly unavailable results and 200 otherwise. Read every mutation's status: complete processing can still mean variant_not_found, ambiguous_variant, context_only, or no_matching_evidence. Missing genes are listed separately in unresolved. If protein changes remain unknown after VEP fallback, the module reports insufficient_annotation rather than inventing them. Case cancerType is used first; sample metadata is a fallback only when the associated case has no cancer type.

## Queued analysis and durable artifacts

Start the backend with `npm run dev` or `npm start`; each command launches the API and worker together using the same MongoDB configuration and production registry. `npm run worker` remains available for deployments that manage API and worker processes separately.

Create a run:

`POST http://localhost:8000/api/v1/profiles/<profileId>/analyses`

```json
{"modules":["clinicalEvidence"]}
```

The 202 response contains analysisId, statusUrl and eventsUrl. Poll `GET /api/v1/analyses/<analysisId>/status`, or follow its SSE events. Fetch `GET /api/v1/analyses/<analysisId>/results/clinicalEvidence` when finished.

The clinicalEvidence handler internally annotates missing fields; selecting an unregistered annotations module is unnecessary. It returns a ModuleResult with a ClinicalEvidence array conforming to the frozen contracts. Detailed assertions, match diagnostics, annotation output and graph remain available via the synchronous endpoint; they are not forced into incompatible frozen contracts. Provider failures or unresolved annotations cause a failed worker module, never a completed empty result. Legitimately absent evidence may produce a completed empty array, with context warnings where applicable.

The annotation service can fall back to existing input annotations when Ensembl is unreachable. That source is visible in annotationResults. The evidence cache/snapshot behavior and matching limitations remain as documented in backend/src/modules/evidence/README.md. Cancer hierarchy matching, complex-profile evaluation, and coordinate-only CIViC resolution remain unsupported.

Other analytical modules are not registered by this integration. Existing COSMIC/clonal model code is preserved by the merge but is not automatically declared an available pipeline handler.

## Verification

`npm test` runs all Vitest suites. Persistence tests invoke Python; install `contracts/python/requirements.txt` in your Python environment. Tests use disposable MongoDB instances and mocked external providers, never the configured application database. New tests exercise real case creation, MAF upload, storage reconstruction, the actual annotation mapper, clinical matching and durable worker artifacts, plus provider/annotation failures and profiles above the lookup batch limit.

## Frontend background evaluations

The main frontend action creates a clinicalEvidence analysis and polls status, avoiding long browser/proxy requests during external lookups. Restart the backend launcher after updating. Handler version: clinical-pipeline-2. The worker saves a compressed, chunked detailed report in clinical_evidence_reports alongside its canonical evidence artifact. Detailed JSON is capped at 32 MiB and verified with SHA-256.

GET /api/v1/analyses/:analysisId/clinical-evidence returns that report after the clinical module completes or fails. Failed modules can expose diagnostic partial/unavailable reports; failure before report generation returns 404. Older completed runs may have only canonical evidence artifacts. Data routes now require Authorization: Bearer <JWT> outside tests. The workspace is shared across authenticated researchers. The synchronous endpoint remains available for debugging; use the worker-backed frontend for long runs.

## Shared-database worker isolation

Set ANALYSIS_QUEUE_NAMESPACE to the same value in an API server and its matching worker. The local clinical workspace uses nisarg_clinical. The namespace prefixes analysis run, attempt, event and artifact collections; cases and mutation profiles remain shared. Workers on the default/other queues cannot claim namespaced jobs. Old analysis history remains in its original collections and is not deleted or migrated. New frontend runs create fresh analyses.

GET /api/v1/health exposes analysisQueueNamespace; authenticated GET /api/v1/analysis/worker-health includes queueCollection. Worker startup logs the namespace and registered module versions. If any value differs between API and worker, restart both from the same configured checkout. Use a unique namespace for incompatible development registries.
