# Frontend API handoff — Phase 6/7

Base URL is the actual configured Express port (default `http://localhost:5000`). Use `GET /api/v1/health` to verify the server; on macOS port 5000 may belong to another application. All protected requests use `Authorization: Bearer <JWT>`. Never place a token in a URL.

Success is `{success:true,data,requestId}`; failure is `{success:false,error:{code,message,details},requestId}`. Preserve X-Request-ID for troubleshooting, without logging tokens or raw genomic payloads.

## Exact supported HTTP inventory

| Method | Path after `/api/v1` | Result |
|---|---|---|
| GET | `/health` | Public DB/server health; legacy `/api/health` also exists |
| POST | `/auth/register` | Local account and JWT |
| POST | `/auth/login` | Local login and JWT |
| POST | `/auth/google` | Verify Google ID token and issue JWT |
| GET | `/auth/me` | Authenticated user |
| POST, GET | `/cases` | Create owned case / list owned cases |
| GET, PATCH, DELETE | `/cases/:caseId` | Read / edit research fields / archive |
| POST, GET | `/cases/:caseId/profiles` | Multipart persistence / profile summaries |
| POST | `/ingestion/inspect` | Multipart inspection, no persistence |
| POST | `/ingestion/normalize` | Stateless normalized canonical profile and sidecars |
| GET | `/profiles/:profileId` | Profile header, not all mutations |
| GET | `/profiles/:profileId/mutations` | Paginated mutation records and documented filters |
| GET | `/profiles/:profileId/copy-number-segments` | Paginated CN records |
| GET | `/profiles/:profileId/quality` | Data quality/diagnostics |
| GET | `/profiles/:profileId/readiness` | Ingestion readiness; runtime module readiness is stricter |
| GET | `/profiles/:profileId/provenance` | Paginated provenance chunks |
| POST | `/profiles/:profileId/clinical-evidence` | Existing stored-profile clinical pipeline |
| GET | `/profiles/:profileId/proteins` | Bounded profile-scoped protein intelligence (<=1000 records, <=25 genes) |
| GET | `/profiles/:profileId/genome-browser` | Sample-grouped genomic tracks (<=10000 records) |
| GET | `/capabilities` | Implementation manifest, explicit blockers, no scientific inference |
| GET | `/analysis/modules` | All eleven registry descriptors |
| GET | `/analysis/worker-health` | Current user's active leases; idle liveness unknown |
| POST, GET | `/profiles/:profileId/analyses` | Submit / list analyses |
| GET | `/analyses/:analysisId` or `/analyses/:analysisId/status` | Authoritative selected-plan state |
| GET | `/analyses/:analysisId/modules` | Module slots |
| GET | `/analyses/:analysisId/modules/:moduleId` | Slot and bounded attempts |
| GET | `/analyses/:analysisId/results` | Paginated artifact index |
| GET | `/analyses/:analysisId/results/:moduleId` | Validated ModuleResult, artifactId and reuse origin |
| POST | `/analyses/:analysisId/cancel` | Cooperative cancellation |
| POST | `/analyses/:analysisId/retry` | Linked retry where eligible |
| GET | `/analyses/:analysisId/events` | Bearer-authenticated SSE with Last-Event-ID |
| GET | `/analyses/:analysisId/summary` | Small metadata/status/capability overview |
| GET | `/analyses/:analysisId/report` | Canonical AnalysisResult plus research sidecars; `?download=true` JSON attachment |
| GET | `/analyses/:analysisId/knowledge-graph` | Completed canonical graph artifact |
| POST, GET | `/analyses/:analysisId/simulations` | Queue independent scenario / list latest 100 child scenarios |
| POST | `/annotations/annotate` | Existing biological annotation contract (different from canonical artifact) |
| GET | `/annotations/cache/stats` | Annotation cache statistics |
| POST, GET | `/evidence/lookup`, `/evidence/contracts` | Existing bounded reference lookup / machine-readable definitions |
| POST | `/pathways/subnetwork` | <=25-gene reference network retrieval; no disruption inference |
| GET | `/pathways/manifest`, `/pathways/genes/:geneSymbol`, `/pathways/:pathwayId` | Existing reference metadata |
| POST, GET | `/proteins/map-mutations`, `/proteins/:geneSymbol` | Existing protein mapping / reference intelligence |
| POST | `/genomics/knowledge-graph` | Existing biological graph format; use analysis graph for canonical merged results |
| POST | `/genome-browser/tracks` | Existing genomic-track contract |

All resource descendants inherit ownership checks, including SSE. Standalone reference and ingestion routes also require authentication. Old standalone biological contracts are not interchangeable with canonical analytical artifacts. Query filters/pagination from `INGESTION.md`, `PERSISTENCE.md`, `ANALYSIS_EVENTS.md` and existing API docs remain in effect.

## Postman flow and exact payloads

1. Register with `{"email":"researcher@example.invalid","password":"a-long-unique-password","name":"Researcher"}`. Read `data.token`; set Bearer authorization for subsequent requests. Login uses email/password; Google uses `{"idToken":"<actual Google ID token>"}`.
2. POST `/cases` with `{"displayLabel":"Research case 001","cancerType":"melanoma","researchNotes":"Research-only"}`. Use `displayLabel` and `researchNotes`, not `label`/`notes`.
3. POST `/ingestion/inspect`, multipart `file`. POST `/ingestion/normalize` using the same file, optional `copyNumber`, and text field `options` containing JSON. Inspect diagnostics before persistence.
4. POST `/cases/<caseId>/profiles` with the same multipart fields. Single-sample example options: `{"metadata":{"tumourPurity":0.8,"sequencingType":"WGS","metadata":{"clonality":{"mutationMultiplicities":{"<actual-normalized-mutation-id>":1}}}}}`. For joint analysis, use `selectedSamples:["tumour","relapse"]`, provide `metadataBySample` entries with each sample's measured `tumourPurity`, and attach copy-number segments labeled with the matching sample IDs. Purity, CN and multiplicity values must be actual supplied inputs, not defaults. The prior normalize response gives IDs; using unchanged input/sample/build preserves them. Persisted original data stays immutable.
5. GET mutation records with **GET**, e.g. `/profiles/<profileId>/mutations?gene=TP53&page=1&limit=50`.
6. POST `/profiles/<profileId>/analyses` with `{"modules":["annotations","pathways","clonalEvolution","clinicalEvidence","knowledgeGraph","resistanceForecast"],"includeOptional":false,"parameters":{"clonalEvolution":{"focusSampleId":"tumour","inferMultiplicity":true},"resistanceForecast":{"drugIds":["<documented-drug-id>"]}}}`. Multi-sample inference requires explicit allele counts at every represented locus in every selected sample; missing observations are not treated as zero. `clonalEvolution` also accepts `normalCopyNumbersBySample`, `normalCopyNumbersByMutation` and `copyNumberStates` for explicit sex-chromosome and copy-number-mixture assumptions. Use only modules appropriate to supplied data. Unknown parameter keys fail validation. Optional dependency ordering occurs when those modules are selected. An Idempotency-Key header is scoped to the profile. Submission returns 202 and durable status/events URLs, not scientific results.
7. Poll status or consume SSE. Fetch `/summary`, paginated `/results`, typed module result and `/report` after progress. Download JSON with `?download=true`.
8. POST `/analyses/<analysisId>/simulations` with `{"configuration":{"exclusivePopulationFractions":{"<clone-id>":1},"scenarioConfiguration":{"parameterProvenance":"hypothetical","netGrowthRatesPerDay":{"<clone-id>":0.01},"drugKillRatesPerDay":{"<drug-id>":{"<clone-id>":0.02}}},"hypotheticalTherapySchedule":[{"drugId":"<drug-id>","startTime":0,"endTime":5,"exposure":null,"exposureUnit":null}],"timePoints":[0,1,2,3,4,5,6,7,8,9,10],"timeUnit":"days"}}`. This example is an explicitly hypothetical one-population research scenario. Every actual clone needs its own disjoint initial fraction/rates; overlapping cellular prevalence cannot substitute. Drug ID must agree with the parent resistance parameters (or the new explicit schedule). `simulationId` is the child **analysis ID**; use existing `/analyses/<simulationId>/status` and `/results/simulation` to retrieve it. The canonical payload also has its own engine-generated simulationId; retain both.

## SSE, states and rendering

Use bearer-capable streaming fetch:

```js
const response = await fetch(eventsUrl, {
  headers: { Authorization: `Bearer ${token}`, 'Last-Event-ID': lastSequence },
  signal: abortController.signal
});
// Parse event-stream chunks with a proper SSE parser; chunks are not whole events.
```

Handle snapshot, persisted module/analysis events, heartbeats and resync_required. Reconnect with the last processed numeric ID; fetch status after resync. Abort on logout/unmount. API tests cover replay, disconnect, cancellation and retry. Do not display 100% progress as 100% scientific success: successfulCoverage is separate.

`QUEUED/RUNNING` are loading states. Terminal states are `COMPLETED`, `PARTIALLY_COMPLETED`, `FAILED`, `CANCELLED`. Inspect each slot's skipReason and errors. Missing resources, unsupported configuration, unavailable handlers and dependency failure have distinct slot reasons. Provider/model failures are not negative biological findings.

The selected-plan `runStatus` can be COMPLETED while canonical `AnalysisResult.status` is PARTIALLY_COMPLETED: frozen v1 aggregate semantics require all ten aggregate sections completed for COMPLETED. Unrequested sections are SKIPPED/NOT_REQUESTED with null data. `moduleStates` preserves actual requested states; `result` contains no invented missing output. Simulation is a sidecar because frozen v1 AnalysisResult has no simulation field. Reused artifacts remain immutable; projected report identities include a provenance note identifying the source analysis.

Visualization sources:

- SBS: named `sbs96Spectrum`, fractional weights, reconstruction metric/version/warnings. Indel functionality is explicitly unavailable.
- Pathways: uncalibrated PageRank mass, affectedGenes, per-mutation contributions and propagatedNetworkScores. Reduced network coverage must be visible.
- Clones: cellularPrevalence is overlapping CCF; exclusivePopulationFraction may be null. Render unresolved ancestry and alternativeTrees honestly.
- Resistance heatmaps: relationships indexed by cloneId/drugId. UNKNOWN has null score; never render unknown as zero sensitivity/resistance.
- Fishplots: simulation timePoints and populationTrajectories in relative burden units; derive relative fractions by dividing each trajectory by same-time totalTumourBurden only when total is positive. Keep original burden series and assumptions. This is not a therapy recommendation.
- Cytoscape: canonical graph nodes map to `{data:{id,type,label}}`, edges to `{data:{id,source,target,relationship,...}}`; preserve supportingEvidenceIds/provenance and identifier namespaces.
- Structures: reference/predicted structures, residue mapping quality, provider availability and supplied structure URLs. No mutation-specific folding claim. Track severityScore remains null; categorical impact colours are display metadata.

HTTP 400/422 means invalid input, 401 requires sign-in, 404 includes inaccessible owned resources, 409 means conflicting state, 413 requires smaller/sectioned retrieval, 429 requires waiting and 503 means a provider/service/resource blocker. Full reports are bounded at 32 MiB; use the paginated artifact index and individual results for larger analyses. Unsupported P2 capabilities and PDF export have no working routes; consult `/capabilities` rather than inventing URLs or showing fake data.
