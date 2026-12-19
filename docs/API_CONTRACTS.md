# API and service contracts — Phase 0

Only `GET /api/v1/health` and backward-compatible `GET /api/health` are implemented. All Python routes below are intended interfaces, not registered Express routes or working clients. Python services may be absent.

## Express envelope

Successful responses use `{ "success": true, "data": {}, "requestId": "opaque-id" }`.
Errors use `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Invalid request", "details": [] }, "requestId": "opaque-id" }`.

Health data contains status (`ok`/`degraded`), database (`connected`/`disconnected`/`connecting`/`disconnecting`/`unknown`) and ISO-8601 timestamp. HTTP status is 200 when connected, 503 otherwise. Legacy health also preserves these three top-level fields. Unknown routes return 404 NOT_FOUND; malformed JSON returns 400 VALIDATION_ERROR; >1 MiB bodies return 413 UNSUPPORTED_INPUT. Errors omit raw values and stacks, including outside production.

`X-Request-ID` accepts an opaque 1–64 character ASCII alphanumeric, underscore or hyphen token; invalid/missing values receive a UUID. Responses echo it. Never encode patient/sample data in correlation tokens.

## Planned Python interfaces

Signature service: `SIGNATURE_ML_SERVICE_URL` (default http://localhost:8001).
Clonal service: `CLONAL_ML_SERVICE_URL` (default http://localhost:8002).
Future calls use `ML_REQUEST_TIMEOUT_MS` (default 120000), JSON content type, X-Request-ID, and schemaVersion 1.0.0. There is no calling or retry logic in Phase 0.

| Owner | Method/path | Request schema | HTTP 200 payload schema |
|---|---|---|---|
| Anuj | GET /health | None | ServiceHealth |
| Anuj | POST /signatures/analyze | ProfileAnalysisRequest | SignatureResult |
| Anuj | POST /pathways/analyze | ProfileAnalysisRequest | PathwayResult |
| Anuj | POST /prediction/predict | ProfileAnalysisRequest | PredictionResult |
| Anuj | POST /prediction/explain | ExplainRequest | ModuleResult, module=explainability, status=COMPLETED |
| Anuj | POST /counterfactual/analyze | CounterfactualRequest | CounterfactualResult |
| Clonal | GET /health | None | ServiceHealth |
| Clonal | POST /clonality/infer | ProfileAnalysisRequest | ClonalResult |
| Clonal | POST /phylogeny/reconstruct | ClonalRequest | ClonalResult |
| Clonal | POST /resistance/forecast | ResistanceRequest | ResistanceResult |
| Clonal | POST /simulation/run | SimulationRequest | SimulationResult |

Each name resolves to `contracts/v1/<name>.schema.json`. Successes are direct contract payloads, not Express envelopes; Pallav's future adapters will wrap them in ModuleResult where needed. Explanation is already enveloped because it has no standalone biological result contract. CounterfactualResult is research-only and not included in AnalysisResult v1. SimulationResult can be exchanged through ModuleResult but is not an aggregate slot in AnalysisResult v1.

Errors use ServiceError and non-2xx HTTP status: 422 VALIDATION_ERROR, 400 UNSUPPORTED_INPUT, 503 SERVICE_UNAVAILABLE, 504 TIMEOUT, 500 MODULE_FAILED/INTERNAL_ERROR. FastAPI's default validation body must be adapted to this contract by the service owner. Do not expose raw Pydantic input/error objects. ErrorCode is canonical; no freeform enum substitutions. Request IDs are correlated over headers and errors.

## Examples

`contracts/fixtures/ProfileAnalysisRequest.valid.json` is a complete synthetic request for the four profile endpoints. Corresponding `SignatureResult.valid.json`, `PathwayResult.valid.json`, `PredictionResult.valid.json` and `ClonalResult.valid.json` show complete payloads, not abbreviated pseudo-JSON. Other endpoint examples use their identically named request and result fixtures. Do not POST fixtures to production or present them as model results.

For example, health (Python):

```json
{"schemaVersion":"1.0.0","status":"ok","service":"signature-ml","version":"dev","timestamp":"2026-01-01T00:00:00Z"}
```

Service validation error:

```json
{"schemaVersion":"1.0.0","error":{"code":"VALIDATION_ERROR","message":"Invalid request","details":[]},"requestId":"synthetic-request"}
```

## Biological conventions

See `contracts/README.md` for normative cross-field rules, genomic coordinates and Python validation. SBS96 is a map with all 96 explicit keys; ordering metadata is in `v1/sbs96-channels.json`. Unknown biological values remain null. References retain source-specific classifications, versions and retrieval times. Model probabilities, clone prevalence and clinical evidence levels have distinct meanings; do not combine them into a universal confidence score. Left alignment/reference correctness cannot be checked without reference data in this phase.

## Phase 6/7 integration update

Frozen `contracts/v1` schemas and fixture expectations remain unchanged. Production adapters validate canonical input/output. `app.scientific_main` serves the real canonical signature/pathway boundary; `app.clonal_main` serves the clonal service existing canonical API. Pathway HTTP input is an explicit `{request: ProfileAnalysisRequest, network: ...}` sidecar, not a redefinition of ProfileAnalysisRequest. Network fields/validation and mathematics are implemented in `ml/app/services/pathway_adapter.py`.

HTTP auth errors extend only the HTTP envelope taxonomy (UNAUTHORIZED/CONFLICT/RATE_LIMITED). Access control and exact endpoint/payload inventory are documented in `SECURITY_AND_ACCESS_CONTROL.md` and `FRONTEND_API_HANDOFF.md`.

`/analyses/:analysisId/report` returns `{result: AnalysisResult, case, readiness, runStatus, moduleStates, researchOnly:true, simulation, simulationUrl}` inside the normal success envelope. Frozen AnalysisResult excludes simulation and requires all ten aggregate sections complete for aggregate COMPLETED; unrequested sections are SKIPPED/NOT_REQUESTED, and selected-plan runStatus is preserved separately. Reused-artifact identity projection records source analysis in provenance and never rewrites stored artifacts. Reports are bounded at 32 MiB; use existing section-specific module results and paginated artifact index for larger results.
