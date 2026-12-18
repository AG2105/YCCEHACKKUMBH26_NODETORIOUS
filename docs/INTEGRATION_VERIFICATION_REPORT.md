# Integration verification report

Audit date: 18 December 2026. This is verification, not a feature milestone. No scientific algorithms, production handlers, authentication policy, shared schemas or teammate implementations were changed. No commit or push was performed.

## 1. Synchronization and scope

- Previous local main: `d764eb7062dc5da7992be8c5af4f7ab100dd369d`.
- Latest audited main: `64caff5afa63838d7e5378835db33702d45308cf`.
- Incoming commits: `be80606` (clinical evaluation), `5406811` (stored-profile clinical pipeline and team merge), `64caff5` (JWT and Google sign-in module).
- Working tree was clean. Fetched, inspected incoming commits/files and fast-forwarded with `git merge --ff-only origin/main`. No divergent work, forced reset, discarded changes or merge conflicts.
- `.env` and credentials were preserved. Existing configuration was checked only for presence, never printed. Actual application data was not used or deleted. Real Express/worker smoke tests used a fresh disposable local MongoDB and a separately generated **test-only** JWT signing secret, not an invented external credential.
- 34 files arrived: evidence provider/repository/lookup/pipeline/graph, production registry, auth/user model/tests, app wiring, documentation/examples and a frontend lockfile. No frontend code was edited or exercised in this backend audit.

## 2. Module status matrix

Status is scoped to the evidence below. VERIFIED means the described behavior was observed, not scientific or clinical validation.

| Module | Status | Actual scope / blocker |
|---|---|---|
| Ingestion, cases, persistence, queue, worker, SSE | VERIFIED | Regression suite and isolated real-server/worker end-to-end flow passed |
| Ensembl annotation | VERIFIED | Live public GRCh38 BRAF reference variant mapped to BRAF/p.V600E; endpoint and clinical adapter exercised |
| STRING | PARTIALLY VERIFIED | Live TP53/BRCA1 interaction retrieved; ENSP protein IDs are incorrectly named ensemblGeneId in mapping/builder |
| Reactome | PARTIALLY VERIFIED | Stable pathway detail request succeeds; implemented HGNC/TP53 mapping returns404 and service reports an empty list |
| UniProt | VERIFIED | Live TP53→P04637, 393-aa sequence, domain/PDB references parsed; protein mapping endpoint exercised |
| RCSB PDB | VERIFIED | Live1TUP metadata parsed, X-ray/2.2Å, source coordinate URL retained; metadata only, coordinates not downloaded |
| AlphaFold | BLOCKED | Actual prediction requests returned403 in this environment; mocked parser tests do not establish live access |
| Biological knowledge graph | IMPLEMENTED BUT NOT INTEGRATED | Standalone mounted endpoint verified with provided annotation; Cytoscape biological contract differs from canonical KnowledgeGraph ModuleResult; no registry handler |
| Genome browser / IGV data | PARTIALLY VERIFIED | Mounted track endpoint and zero-based feature conversion verified; no real IGV browser rendering/session was tested |
| CIViC direct evidence | VERIFIED | Anonymous live GraphQL, exact public variant match, accepted records, canonical evidence/graph validation |
| Stored-profile clinical evidence | VERIFIED | Real persistence→live VEP→live CIViC→durable canonical worker artifact; completed and partial runs observed |
| Drug sensitivity intelligence | PARTIALLY VERIFIED | Param implements caller-supplied quantitative assay summaries; no GDSC/DepMap retrieval or general drug database API |
| Cancer cohort intelligence / similarity | NOT IMPLEMENTED | Node cohort/similarity directories have no execution service; PCAWG signature-validation tooling is not a cohortComparison handler |
| Signature decomposition | IMPLEMENTED BUT NOT INTEGRATED | Independent WGS SBS96/NNLS CLI exists, canonical export optional; default FastAPI signature endpoint remains501 and Node handler unavailable |
| Pathway analysis | PARTIALLY VERIFIED | Network retrieval/store and isolated Python propagation primitive exist; no complete canonical PathwayResult engine/API |
| Clonal reconstruction / phylogeny | IMPLEMENTED BUT NOT INTEGRATED | Independent canonical FastAPI service exists; explicit purity/CN/VAF/multiplicity requirements; no Node adapter |
| Resistance forecasting / simulation | IMPLEMENTED BUT NOT INTEGRATED | Canonical research baseline/API exists; unknown scores remain null without assays; simulation requires explicit hypothetical/assay-derived rates |
| Local JWT auth | PARTIALLY VERIFIED | Real isolated MongoDB register/login/me and negative paths pass; resource protection, expiry/configuration hardening remain incomplete |
| Google sign-in | PARTIALLY VERIFIED | Existing mock tests pass and code inspected; no valid real Google ID token supplied, so live positive OAuth verification is BLOCKED |
| Prediction / explainability | NOT IMPLEMENTED | Scaffold/TODO functions and no trained checkpoints/adapters; not registered |

## 3. Newly implemented code and interfaces

New evidence files: `backend/src/integrations/civic/civic.client.js`, `.queries.js`, `.mapper.js`; `backend/src/modules/evidence/evidence.{schema,repository,matcher,service,handover,graph,pipeline,routes}.js`; README/example/CLI; `tests/evidence.test.js`, `clinicalPipeline.test.js`, fixture helper.

New production integration: `backend/src/modules/analysis/productionRegistry.js`; analysisService now defaults to createProductionRegistry(persistence). App mounts the standalone scientific routers and adds the stored-profile clinical endpoint.

New auth: `backend/src/models/user.js`; `backend/src/modules/auth/{auth.routes,auth.service,auth.middleware,google.client,jwt,index}.js`; `tests/auth.test.js`. Uses built-in crypto scrypt/HMAC and Google's tokeninfo endpoint, not Passport or an authorization-code callback flow. GOOGLE_CLIENT_SECRET is listed in the example but not read by the implemented ID-token verification path.

Existing scientific clients/services inspected include Ensembl, STRING/Reactome network store, UniProt/PDB/AlphaFold, biological graph and genome-browser code, `ml/signatures`, `ml/app/clonal_main.py` and its clonal/resistance/simulation services, original FastAPI scaffold, requirements and test suites.

## 4. Full HTTP API inventory

All Node paths below are actually mounted under `/api/v1`, except legacy `/api/health`. Health is GET; retrieval is GET; ingestion/analysis submission is POST. Scientific standalone outputs are not automatically canonical analysis artifacts.

| Method | Path | Input/output and availability |
|---|---|---|
| GET | /api/health; /api/v1/health | DB state/timestamp; legacy fields preserved |
| POST | /api/v1/ingestion/inspect; /normalize | Multipart file/options; stateless metadata or canonical profile/sidecars |
| POST, GET | /api/v1/cases | Research-case JSON / bounded list |
| GET, PATCH, DELETE | /api/v1/cases/:caseId | Metadata/count / allowlisted edit / archive |
| POST, GET | /api/v1/cases/:caseId/profiles | Multipart persistence summary / READY profile list |
| GET | /api/v1/profiles/:profileId | Profile header/source metadata |
| GET | /api/v1/profiles/:profileId/mutations | Bounded filtered canonical mutation list |
| GET | /api/v1/profiles/:profileId/copy-number-segments | Bounded canonical segment list |
| GET | /api/v1/profiles/:profileId/quality; /readiness; /provenance | Stored sidecars, provenance chunk pagination |
| POST, GET | /api/v1/profiles/:profileId/analyses | Queued analysis creation / list |
| GET | /api/v1/analyses/:analysisId; /status | State/progress/coverage/module projection |
| GET | /api/v1/analyses/:analysisId/modules; /modules/:moduleId | Module status and attempt snapshots |
| GET | /api/v1/analyses/:analysisId/results; /results/:moduleId | Authoritative artifact list / validated result |
| GET | /api/v1/analyses/:analysisId/events | Persisted SSE, Last-Event-ID |
| POST | /api/v1/analyses/:analysisId/retry; /cancel | Linked eligible retry / cooperative cancel |
| GET | /api/v1/analysis/modules; /worker-health | Registry / active leases and queue summary |
| POST | /api/v1/auth/register; /login; /google | Local credentials or Google ID token → user/JWT |
| GET | /api/v1/auth/me | Bearer-authenticated user lookup |
| GET | /api/v1/evidence/contracts | Evidence request/output JSON schema descriptions |
| POST | /api/v1/evidence/lookup | <=50 annotated mutations, optional disease → detailed source-attributed evidence/graph |
| POST | /api/v1/profiles/:profileId/clinical-evidence | Stored profile ID → live enrichment/evidence result; synchronous, does not save artifact |
| POST | /api/v1/annotations/annotate | Separate biological profile shape → VariantAnnotationResult |
| GET | /api/v1/annotations/cache/stats | Per-router VEP cache metadata |
| POST | /api/v1/pathways/subnetwork | Genes/score/expansion → biological network shape |
| GET | /api/v1/pathways/manifest | Offline snapshot availability; currently not built |
| GET | /api/v1/pathways/genes/:geneSymbol | Pathways/neighbors; live gene→Reactome mapping presently empty |
| GET | /api/v1/pathways/:pathwayId | Stable pathway detail |
| POST | /api/v1/proteins/map-mutations | Mutations grouped by gene → protein/structure metadata |
| GET | /api/v1/proteins/:geneSymbol | Optional proteinChange query → protein intelligence |
| POST | /api/v1/genomics/knowledge-graph | Annotated mutations/network/proteins → biological Cytoscape graph |
| POST | /api/v1/genome-browser/tracks | Sample/build/annotated mutations → track feature JSON |

Original Python scaffold (`ml/app/main.py`, port8001): GET `/health`, `/api/v1/health`, `/api/v1/status`; POST `/api/v1/analyze`, `/api/v1/signatures/analyze`, `/api/v1/pathways/analyze`, `/api/v1/predictions/subtype`, `/api/v1/evidence/search`, `/api/v1/clones/reconstruct`, `/api/v1/simulation/resistance`. The analytical routes deliberately raise EnginePending/501; inventory reports engines false. They do not call the independent signature CLI or Param service.

Param service (`app.clonal_main:app`, port8002): GET `/health`; POST `/clonality/infer` (ProfileAnalysisRequest→ClonalResult), `/phylogeny/reconstruct` (ClonalRequest→ClonalResult), `/resistance/forecast` (ResistanceRequest→ResistanceResult), `/simulation/run` (SimulationRequest→SimulationResult). These use shared canonical validators; no Node HTTP adapters are present. FastAPI docs/OpenAPI are framework routes, not new scientific computation.

## 5. Production registry and orchestration

| Canonical module | Production handler |
|---|---|
| clinicalEvidence | available, clinical-pipeline-1; genuine stored-profile enrichment and CIViC lookup |
| annotations, signatures, pathways, prediction, explainability | unavailable |
| clonalEvolution, resistanceForecast, simulation | unavailable |
| knowledgeGraph, cohortComparison | unavailable |

Express analysisRoutes and the independent worker both construct analysisService, whose default now calls the same createProductionRegistry. No separate worker bootstrap silently drops this registration. Tests using explicitly injected synthetic registries remain test-only.

clinicalEvidence has no hard/optional dependencies: missing annotation is performed inside its adapter rather than forcing the unavailable standalone annotations slot. It uses a frozen canonical profile, case disease context and genuine source retrieval. Readiness currently checks only nonempty mutations; detailed gene/protein/provider sufficiency is determined during pipeline execution. It refuses partial/unavailable results as completed artifacts. Legitimate no-evidence findings can be complete with an empty canonical array; read detailed status/warnings, not just array length.

Registered timeout300000 ms, idempotent=true, maxAttempts1. Thus transient failures can be marked eligible for manual retry but are not automatically attempted twice merely because global default is2. The handler checks cancellation before/after provider phases; outbound VEP/CIViC operations use their own timeouts and do not directly consume the orchestration AbortSignal. Publication fencing still prevents cancelled/expired attempts from publishing. Actual external termination is not guaranteed.

Source retrieval timestamps and module version are retained. CIViC dataset release is unknown/null (not fabricated). Complete outputs validate as ModuleResult/ClinicalEvidence; evidence graph validates as canonical KnowledgeGraph. Detailed assertions and annotation/context diagnostics live in the synchronous response and are not forced into incompatible frozen fields.

## 6. Dependencies, environment and resources

- Backend `npm ci` succeeded from the existing package-lock.json. Incoming auth/evidence code required no new npm runtime library. Node22.23.2 satisfies the declared Node22.13+/24/26 range. All Vitest `tests/**/*.test.js` files were discovered; no exclusion was added.
- npm audit reported two moderate development findings through nodemon/minimatch, zero high/critical findings. No `audit fix --force`, dependency downgrade or lockfile rewrite was applied. Advisories: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4).
- Python uses requirements ranges, not a pinned lock. A separate temporary Python3.11.15 venv was created; the system Python3.13 installation and project credentials/environments were not modified. Installed documented `ml/requirements-dev.txt` plus `requirements-ml.txt` for the independent signature suite. Exact test results/versions are recorded below.
- New environment settings: CIVIC_API_URL (HTTPS), CIVIC_API_KEY (optional anonymous access works), CIVIC_TIMEOUT_MS100..60000, CIVIC_SNAPSHOT_PATH (optional JSON snapshot), CIVIC_OFFLINE; JWT_SECRET and JWT_EXPIRES_IN_SECONDS; GOOGLE_CLIENT_ID and unused GOOGLE_CLIENT_SECRET example field. These new auth/CIViC fields are not integrated into the central Zod environment schema. Existing local key presence was checked without values: MongoDB/JWT/Google fields present; CIViC key and snapshot absent. Presence does not certify correctness/strength or complete Google sign-in.
- Ensembl uses fixed GRCh37/38 endpoints and configurable constructor timeouts/cache. STRING/Reactome/UniProt/PDB/AlphaFold clients use fixed public endpoints and constructor timeouts. No API credentials were required for successful public smoke tests.
- STRING/Reactome offline network snapshot is absent; manifest says not_built_yet. Build requires the documented large STRING v12/reactome inputs, not toy production fallback.
- Downloaded only the small official COSMIC_v3.6 GRCh38 matrix (176767 bytes) into the existing ignored reference directory, SHA256 verified against the repository manifest. No patient files or large genome/cohort data were downloaded. Full matched reference FASTA/.fai, GRCh37 matrix and pinned PCAWG subset remain operator-supplied resources. No trained prediction checkpoint exists. No GDSC/DepMap cohort data exists beyond placeholders.

## 7. Automated verification

- Pre-sync backend baseline: **203 tests /10 files passed** (the older own-implementation count184 is superseded by merged teammate tests).
- Post-sync backend: **224 tests /13 files passed**; includes auth, clinicalPipeline and evidence suites, plus previous persistence/worker/retry/cancellation/SSE tests unchanged.
- `npm run lint`: PASS.
- `npm run validate:contracts`: PASS,28 schemas/66 fixtures.
- `python3 contracts/python/validate.py`: PASS using the existing validator environment; isolated Python results below.
- `npm ci`: PASS; no missing Node runtime dependencies.
- No test runner conflict, hidden suite exclusion or weakened test was needed for execution; Python lint findings are separately reported below. Existing auth tests use a custom test error handler, so they do not catch the central app's auth error-code mismatch described later.

### Python results (documented isolated Python3.11.15 environment)

- `cd ml && /tmp/med03-integration-audit-venv/bin/python -B -m pytest tests/ -q -ra`: **97 passed,1 skipped** in21.71 s. The explicit skip is `tests/test_signatures.py:5`, the original pending withheld-mixture test. Actual clonal/phylogeny/resistance/simulation and real Uvicorn API tests executed; they were not skipped.
- From repository root, `.../python -B -m pytest ml/signatures/tests -q -ra`: **21 passed,1 skipped** in4.18 s. The skip is `ml/signatures/tests/test_pcawg.py:25`: pinned PCAWG subset/GRCh37 matrix absent. Matrix-dependent GRCh38 NNLS/export tests executed with the official hash-verified matrix; no tiny production substitute or test weakening was introduced.
- Isolated `python -B contracts/python/validate.py`: PASS,28 schemas/66 fixtures. `python -m pip check`: PASS, no broken requirements. The original reference downloader also validates the installed matrix as96x101 after dependencies are installed.
- The declared install supports Python3.11 and succeeded with FastAPI0.168.3, Starlette1.10.0, Uvicorn0.58.0, Pydantic2.14.4, NumPy2.4.6, SciPy1.17.1, pandas2.3.3, scikit-learn1.9.1, NetworkX3.6.1, pyfaidx0.9.4, pytest9.2.0, Ruff0.17.8, jsonschema4.26.0 and referencing0.37.0. These are resolved range-compatible versions, not a repository Python lockfile. Wheel downloads were slow; no global Python packages or project environment were overwritten.
- **Python lint does not pass.** Documented `cd ml && python -m ruff check .` reports **71 findings** under permitted Ruff0.17.8 defaults: I00121, C40824, TRY00410, B0084, B0233, RUF1002, SIM9052, and one each UP017/BLE001/RUF007/S102/SIM117. Ruff debug reports default settings, not an inherited user configuration. No finding was hidden by excludes/select changes, auto-fixes or unsafe scientific rewrites.
- Findings include import order/style, three loop-closure warnings in resistance/population and simulation code, broad exception handling, and the trusted-local-schema-loader exec flag. Closure warnings need owner review; passing numerical tests do not prove every future asynchronous/use pattern safe. This audit did not claim them all functional bugs or silently change the algorithms.

Total observed passing tests:224 backend +97 ML +21 independent signature = **342 passed**, plus **2 explicitly reported Python skips**. Backend lint passes; Python lint remains a reported integration-quality blocker.


## 8. Live external verification

Only public reference identifiers were sent. No actual patient/sample identifiers, files, cancer context or application credentials were sent to third parties. Ensembl receives an explicit audit-only ID and a public reference variant; CIViC receives gene/protein identifiers while context matching stays local. Structure coordinates/media were not downloaded.

| Client and request | Observed result |
|---|---|
| Ensembl VEP GRCh38 chr7:140753336 A>T | HTTP200; annotationSource=ensembl_vep, BRAF, p.V600E, missense_variant; original audit mutationId retained |
| STRING TP53 + BRCA1, threshold700 | HTTP200;2 nodes/1 edge, score999/0.999. The request's literal `%0d` encoding was accepted in this live case; do not diagnose it as broken solely from URL encoding |
| Reactome implemented HGNC/TP53/pathways | HTTP404; mapped list empty. Numeric HGNC11998 probe also404; UniProt/P04637/pathways returned200 with46 records. The installed gene mapping path/identifier needs owner review, not a blanket claim that Reactome is down |
| Reactome stable R-HSA-109581 | HTTP200, Apoptosis detail parsed |
| UniProt reviewed human TP53 | HTTP200;P04637,393 amino acids,29 domain/region features,318 PDB cross references |
| RCSB PDB1TUP | HTTP200;X-RAY DIFFRACTION,2.2Å; source URL retained |
| AlphaFold P04637 prediction | HTTP403 on initial and confirmation probes; access/provider/edge policy blocker in this environment, not verified live metadata functionality |
| CIViC BRAF V600E, melanoma context | Anonymous GraphQL200; variant12;119 accepted evidence items,6 assertions;18 directly context-matched canonical evidence records. Source links, retrieval time, original classification and canonical evidence/graph validated |

These are time-of-audit observations, not guarantees about future provider availability or clinical relevance. CIViC source [variant12](https://civicdb.org/variants/12) retains its publication/evidence links. No universal evidence score, drug response probability or clinical recommendation was inferred.

Existing mocked unit tests cover response parsing, cache, errors and unavailable data. An additional audit-only **synthetic transport** test exercised real AbortSignals with30 ms client deadlines: Ensembl explicitly returned unavailable; STRING/Reactome/UniProt/PDB/AlphaFold threw AbortError at31–32 ms. These were not live provider timeouts. Static inspection shows those clients clear deadlines after response headers, before JSON body parsing; stalled bodies are not covered by the timer. Civic uses AbortSignal.timeout on the fetch/body path and its existing retry/pagination tests passed. High-level pathways/proteins services catch some provider errors into empty/null data, so HTTP200 is not proof that every provider worked.

## 9. Isolated end-to-end results

Started the actual `src/server.js` and independent `src/workers/analysis.worker.js` as separate child processes against a disposable standalone MongoDB, on an ephemeral loopback port. Used public-reference BRAF with a synthetic sample/case and no production execution mocks.

1. Legacy/versioned health:200; registry/worker-health:200.
2. Created research case without JWT:201 (also confirms the resource-protection gap).
3. Inspected and normalized synthetic MAF:200; canonical MutationProfile valid.
4. Persisted profile:201, exact one mutation; retrieved mutation list:200 without JWT.
5. Stored-profile synchronous clinical pipeline:200/complete; real VEP supplied BRAF/p.V600E; live CIViC matched;18 canonical evidence records; graph contract valid. Original persisted mutation annotations were not rewritten by the pipeline.
6. Queued clinicalEvidence:202 → actual worker COMPLETED,100% successful coverage; authoritative18-record ModuleResult valid. SSE persisted IDs1..5 and terminal event received.
7. Queued annotations + clinicalEvidence:202 → annotations SKIPPED/MODULE_UNAVAILABLE, clinicalEvidence COMPLETED → PARTIALLY_COMPLETED,50% successful coverage. SSE IDs1..6 and terminal event; same valid evidence artifact behavior. No synthetic handlers substituted for unavailable modules.
8. Mounted annotation/evidence/graph/browser/network/protein endpoints were exercised individually (Postman payloads below). Live protein response had RCSB structures but no AlphaFold structure, consistent with403. Manifest loaded=false and TP53 pathways=[] were recorded as limitations, not scientific negative findings.
9. Actual isolated MongoDB local auth: registration201, login200 with JWT, /me200 with token,401 without token/wrong password. Tokens/secrets were never printed or included in the report. Google positive login was not attempted with fabricated credentials.
10. Children were stopped and only the disposable database/server files removed. Existing application records were not touched.

## 10. Contract, identity and scientific interpretation findings

- Canonical core contracts remained unchanged and pass Node/Python validators. Production clinical evidence artifacts/graph also validated against them after live retrieval.
- Clinical pipeline preserves original mutationId/sample grouping/assembly coordinates, uses associated case cancerType first and leaves original profile immutable. The adapter still matches CIViC by exact protein name/alias rather than independently verifying transcript/coordinate equivalence; that limitation is explicitly warned. It conservatively projects directly context-matched evidence and retains original evidence level/direction/publication links. Complex profiles and cross-disease records are not promoted to direct applicability.
- Node biological output family (`contractVersion`, Cytoscape nodes/edges, Structure nodes, AFFECTS_GENE, etc.) differs from canonical KnowledgeGraph/AnnotationResult ModuleResult. A standalone200 response must not be passed straight into the worker as a canonical result. clinicalEvidence has an explicit adapter; other modules still lack one.
- STRING client and offline builder strip `9606.` from ENSP IDs into a field named ensemblGeneId. ENSP is a protein identifier, not ENSG. A confirming live request returned BRCA1 as9606.ENSP00000418960 and TP53 as9606.ENSP00000269305, both copied into ensemblGeneId. This semantic identifier mismatch is not caught by shape-only biological tests. No speculative mapping or scientific algorithm change was made in the audit.
- Readiness for Param cannot rely solely on Phase1 clonal readiness: his actual model also requires explicit mutation multiplicities in sample.metadata.clonality.mutationMultiplicities. Neither purity nor multiplicity should be guessed. Canonical FastAPI outputs retain overlapping cellular prevalence, unresolved ancestry and research-only simulation assumptions.
- Quantitative resistance uses caller-supplied paired assay observations with exact context; narrative CIViC evidence does not manufacture response scores/rates. Node has no automatic GDSC/DepMap ingestion. Cohort placeholder folders and PCAWG validation tooling are not a working similar-tumour API.
- The signature CLI can emit canonical SignatureResult with `--analysis-id`; its default audit JSON is a different schema. Main FastAPI `/api/v1/signatures/analyze` still501 and differs from the Phase0 proposed unprefixed service endpoint. No Node HTTP adapter connects it. WGS fitting requires matched FASTA and pinned matrix, and does not establish indel signatures or panel/exome validity.
- Evidence currently duplicates parts of canonical ClinicalEvidence/KnowledgeGraph shape in Zod rather than referencing only canonical JSON Schema. Actual outputs validated in this audit, but this is a future drift risk. The clinical adapter throws MISSING_INPUT_FIELDS, not in the canonical ErrorCode enum; ExecutionFailure sanitizes it to MODULE_FAILED, losing specificity without fabricating success.

## 11. Security observations

1. **Authentication does not protect genomic resources.** Only `/auth/me` uses requireAuth. Cases/profiles/mutations/clinical-evidence/analyses/results/SSE remain accessible without a token. Case/profile schemas have no user ownership field or per-user filters. Isolated live create/retrieve proved this. Login existence does not establish authorization; real patient deployment remains blocked.
2. JWT signing/verification and scrypt-based local login worked with an explicit ephemeral test secret. Negative transport tests and existing auth tests validate tampered/wrong-secret tokens. An audit-only locally signed token lacking exp was nevertheless accepted: verifyJwt checks expiry only when exp is numeric and does not enforce required sub/issuer/audience/header policy. This is not a demonstrated signature bypass, but requires hardening before security claims.
3. Google ID-token positive verification is not live-verified. Code checks audience only if GOOGLE_CLIENT_ID is nonempty; a mocked verified token from another audience is accepted when clientId is omitted. Missing configuration should fail closed. Current local configuration has the field present, but its value was not read out or certified; do not infer that the current user is affected by the omitted-config probe. The implementation does not independently validate token claims beyond tokeninfo/email/aud checks, and outbound verification has no explicit timeout.
4. Auth config is absent from central environment validation. Registration writes the user before signing; with missing JWT_SECRET it can leave an account while returning500. Existing `.env` has a secret present; it was not overwritten. No rate limiting/resource-ownership system was added in this audit.
5. In the actual app, auth middleware's ordinary Error with401/409 is rendered by central errorHandler as INTERNAL_ERROR/"Internal server error" (status is retained), because only typed ingestion/persistence errors are recognized. Standalone auth tests replace that handler, hiding this integration mismatch. Canonical ErrorCode also lacks UNAUTHORIZED/CONFLICT; coordinate any error-contract extension rather than silently changing shared schemas.
6. Existing Pino request logging omits bodies, URLs, headers/tokens and raw exceptions. New evidence/provider paths do not print raw genomic records. Cache sizes and output limits are mixed: VEP/protein/network maps and synchronous clinical results are not globally bounded like the core artifact reader, so large exposed workloads need admission/output controls before deployment.
7. Auth Google/email fields are personal data; this audit used only `example.invalid` synthetic accounts. No actual Google token, patient genome or application password was disclosed or submitted externally.

## 12. Postman requests and examples

Set `baseUrl` to the configured Express URL (for example `http://localhost:8000`), not a guessed port. Audit itself used an isolated ephemeral port. Save `caseId`, `profileId`, `analysisId` from synthetic setup responses. JSON examples use **Body→raw→JSON**; GET uses Body→none. Auth tokens should be local Postman environment variables, not committed files. All observations below refer to synthetic/public data.

### Auth (new mounted endpoints)

- `POST {{baseUrl}}/api/v1/auth/register`
  `{"email":"audit@example.invalid","password":"SyntheticOnly42!","name":"Synthetic Audit"}` →201, save data.token.
- `POST {{baseUrl}}/api/v1/auth/login`
  `{"email":"audit@example.invalid","password":"SyntheticOnly42!"}` →200.
- `GET {{baseUrl}}/api/v1/auth/me`, header `Authorization: Bearer {{token}}` →200. Omit token →401 (error-code mismatch noted above).
- `POST {{baseUrl}}/api/v1/auth/google`, JSON `{"idToken":"{{realGoogleIdToken}}"}`. This is the required shape, **not a verified live positive request**. Supply a legitimate ID token for the configured client; no fake token/key was used to claim Google functionality.

### Clinical evidence (new endpoints, live verified)

- `GET {{baseUrl}}/api/v1/evidence/contracts` →200.
- `POST {{baseUrl}}/api/v1/evidence/lookup`

```json
{"sampleId":"SYNTHETIC_AUDIT","cancerType":{"name":"melanoma"},"mutations":[{"mutationId":"public-braf","gene":"BRAF","proteinChange":"p.V600E"}]}
```

→200; inspect data.status/results, source links and match context, not just success=true.

- `POST {{baseUrl}}/api/v1/profiles/{{profileId}}/clinical-evidence`, no body →200/complete for the public-reference fixture below. This performs live enrichment when protein annotation is missing.
- Create persistent source with `POST {{baseUrl}}/api/v1/cases`, JSON `{"displayLabel":"Synthetic public-reference audit","cancerType":"melanoma"}`; save data.caseId. Then POST `/api/v1/cases/{{caseId}}/profiles`, Body→form-data `file` of type File containing this **synthetic sample/public reference** MAF (tabs, not commas):

```text
Hugo_Symbol	NCBI_Build	Chromosome	Start_Position	End_Position	Reference_Allele	Tumor_Seq_Allele2	Tumor_Sample_Barcode
BRAF	GRCh38	7	140753336	140753336	A	T	SYNTHETIC_AUDIT
```

Save data.profile.profileId. Existing core ingest endpoints `/ingestion/inspect` and `/normalize` accept the same file. No patient file is needed.

- `POST {{baseUrl}}/api/v1/profiles/{{profileId}}/analyses`, JSON `{"modules":["clinicalEvidence"],"independentRerun":true}` →202. Start worker separately, GET `/analyses/{{analysisId}}/status`, GET `/events` (or curl -N), GET `/results/clinicalEvidence`. Observed COMPLETED100% with18 genuine canonical records.
- Repeat with `{"modules":["annotations","clinicalEvidence"],"independentRerun":true}` to verify genuine partial completion: unavailable annotations skipped, clinicalEvidence succeeds, coverage50%.

### Newly mounted standalone genomic interfaces

- `POST {{baseUrl}}/api/v1/annotations/annotate`

```json
{"sampleId":"SYNTHETIC_AUDIT","genomeBuild":"GRCh38","mutations":[{"mutationId":"public-braf","chromosome":"7","position":140753336,"referenceAllele":"A","alternateAllele":"T"}]}
```

→200, live BRAF/p.V600E. `GET {{baseUrl}}/api/v1/annotations/cache/stats` →200 (that router's cache, not every process/pipeline cache).

- `POST {{baseUrl}}/api/v1/pathways/subnetwork`, JSON `{"genes":["TP53","BRCA1"],"minScore":700,"expandNeighbors":false}` →200, live STRING2 nodes/1 edge; Reactome enrichment incomplete.
- `GET {{baseUrl}}/api/v1/pathways/manifest` →200/loaded=false.
- `GET {{baseUrl}}/api/v1/pathways/genes/TP53?minScore=700` →200 with neighbors but pathways=[] from the mapping issue; **not verified as a true no-pathways result**.
- `GET {{baseUrl}}/api/v1/pathways/R-HSA-109581` →200 live detail.
- `GET {{baseUrl}}/api/v1/proteins/TP53?proteinChange=p.R175H` →200/P04637, RCSB structures; AlphaFold remains blocked.
- `POST {{baseUrl}}/api/v1/proteins/map-mutations`, JSON `{"mutations":[{"mutationId":"public-p53","gene":"TP53","proteinChange":"p.R175H"}]}` →200, proteins array.
- `POST {{baseUrl}}/api/v1/genomics/knowledge-graph`

```json
{"sampleId":"SYNTHETIC_AUDIT","annotatedMutations":[{"mutationId":"public-braf","gene":"BRAF","chromosome":"7","position":140753336,"referenceAllele":"A","alternateAllele":"T","proteinChange":"p.V600E"}],"proteins":[]}
```

→200,2 biological nodes/1 edge. Rich optional pathwayNetwork/protein inputs use the biological contract family, not canonical KnowledgeGraph JSON.

- `POST {{baseUrl}}/api/v1/genome-browser/tracks`

```json
{"sampleId":"SYNTHETIC_AUDIT","genomeBuild":"GRCh38","annotatedMutations":[{"mutationId":"public-braf","gene":"BRAF","chromosome":"7","position":140753336,"referenceAllele":"A","alternateAllele":"T","proteinChange":"p.V600E"}]}
```

→200,one track. Expected feature start140753335/end140753336; actual IGV rendering was not tested. Display impact severity is a heuristic, not a calibrated clinical probability.

Existing case/profile/pagination/retry/cancel/SSE request examples remain in PERSISTENCE.md and ANALYSIS_ORCHESTRATION.md. This report inventories them but does not add new APIs.

## 13. Minimal integration fixes

None required to synchronize, install Node dependencies or pass the existing backend suite. No scientific algorithm/test/schema was changed, no tests excluded, no forced npm updates or auth feature expansion performed. Findings that need owner decisions (auth ownership/policy, Reactome/STRING identifier semantics, error-code coordination) are reported rather than silently patched. Some older milestone READMEs still say all handlers are unavailable; the current productionRegistry and appended clinical pipeline documentation supersede that statement. No misleading older milestone was treated as runtime evidence. Audit harnesses and raw outputs were kept in `/tmp`; only this report is a tracked working-tree change. Downloaded official COSMIC matrix is ignored reference data, not a committed dataset.

## 14. Remaining Phase 6 work

1. Resolve the71 reported Python lint findings through owner review and pin/review the Python/Ruff toolchain; do not claim the whole repository lint is green.
2. Add owner-approved Node HTTP/CLI adapters for Param's canonical service and Anuj's independent signature engine; do not point Node at the501 scaffold and call it integrated.
3. Agree signature FastAPI route/body/export, reference context/build/WGS eligibility and model/catalog versions. Preserve output diagnostics and distinguish audit JSON from canonical SignatureResult.
4. Add actual multiplicity/assay/rate readiness for Param, exact scientific constraints and cooperative cancellation propagation. Narrative clinical evidence is not a sensitivity model.
5. Coordinate canonical adapters for standalone annotations, network/pathway results, protein data and biological graphs. Resolve ENSP-vs-gene and Reactome mapping semantics before advertising identifier correctness.
6. Resolve AlphaFold HTTP403 access in the target environment and verify live metadata/coverage, without replacing missing structures with fabricated results.
7. Supply validated local FASTA/index, offline network files and any approved cohort/trained checkpoints. General cohort/similarity/prediction/explainability remain unavailable; do not infer availability from placeholder directories.
8. Before any nonlocal/patient use, implement and review authentication enforcement/ownership, closed configuration handling, Google audience/timeouts, JWT claims and canonical error semantics in a separately coordinated security change.
9. Keep production module status honest: clinicalEvidence is the only newly wired handler. Review external-cache/output bounds and reference freshness/compatibility before broader production workloads.

## 15. Audit artifacts and limitations

Temporary evidence files: `/tmp/med03-external-audit.json`, `/tmp/med03-e2e-audit.json`, `/tmp/med03-negative-audit.json`; audit scripts were temporary and are not production features. Live results are small public-reference smoke cases, not validation against a cancer cohort or evidence-effectiveness benchmark. Negative timeout probes used synthetic transports; Google positive auth and browser rendering were not live-tested. A successful unit suite does not close the security/identifier/availability gaps above. No application records were overwritten/deleted and nothing was committed or pushed.
