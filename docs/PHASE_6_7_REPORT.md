# Phase 6/7 implementation report

Date: 18 December 2026. Repository safely fetched and confirmed up to date on `main` at `64caff5afa63838d7e5378835db33702d45308cf`; no incoming conflicts. Existing untracked integration audit and credentials were preserved. No frontend files changed. No commit or push was made.

**Milestone remains scientifically incomplete** because matching human reference FASTA, indel signatures, approved predictive/quantitative cohorts and validated trained prediction/explanation artifacts remain unavailable. Installed handlers and successful infrastructure are not proof of scientific or clinical performance.

## Reused teammate work and files

Reused Anuj's official hash-verified SBS96/COSMIC NNLS and NetworkX propagation primitive; Param's canonical clonal/phylogeny, quantitative assay and research simulation engines; Vedansh's VEP/STRING/Reactome/UniProt/RCSB/AlphaFold clients, biological graph builder and genomic-track builder; Nisarg's stored-profile enrichment, CIViC matching and canonical clinical-evidence handover. No replacement numerical fitting, cloning or resistance algorithm was invented. Frozen v1 contracts are unchanged.

New integration code:

- `backend/src/clients/http.js`, `ml.js`: bounded full-body HTTP, cache and shared canonical ML client.
- `backend/src/middleware/resourceAccess.js`, `modules/auth/rateLimit.js`: resource ownership and bounded sign-in limiting.
- `backend/src/modules/analysis/scientificAdapters.js`, `pathwayAdapter.js`, `graphAdapter.js`: real production boundaries.
- `backend/src/modules/reports/{report.service,report.routes,simulation.routes}.js`: authoritative consolidation, JSON export and durable independent scenarios.
- `backend/src/modules/profiles/enrichment.routes.js`: profile-scoped protein/track access.
- `ml/app/scientific_main.py`, `services/{signature_adapter,pathway_adapter,reference_normalization}.py`: real Python boundary, deterministic pathway baseline and explicit reference utilities.
- `ml/scripts/{normalize_reference,prepare_benchmark,evaluate_prediction}.py`: reproducible preprocessing/evaluation interfaces; `ml/requirements-integration.lock.txt`: exact tested environment.
- `backend/tests/milestone.test.js`, `tests/helpers/authenticatedApp.js`, `scripts/smoke-milestone.js`, `ml/tests/test_scientific_adapters.py`.

Modified core app/server/registry/worker, auth, persistence ownership, provider clients, source network builder, API regression tests and Python lint findings. Existing API tests now send real signed test bearer headers and create owned fixtures; security tests separately exercise anonymous/cross-user failures. The full path inventory is `PHASE_6_7_FILES.txt`.

## Scientific/transport fixes

- STRING ENSP protein identifiers no longer masquerade as ENSG gene identifiers, including the offline builder. Live UniProt mappings supply a gene ID only for a matching protein cross reference; unresolved/provider failure states stay explicit.
- Reactome gene lookup now resolves reviewed human UniProt accessions, retaining stable R-HSA IDs. Unsupported HGNC calls were removed. Provider failures are not silently converted to empty pathway results.
- AlphaFold supports current modelEntityId/sequenceStart/sequenceEnd fields, retains compatible legacy forms and uses only actual supplied URLs. HTTP403 remains unavailable; RCSB fallback remains independent. Structure metadata is not a mutated conformation calculation.
- Full response-body parsing is timed and size-bounded. Caller cancellation propagates through compatible biological/clinical/ML clients. Transient idempotent reference retrieval has bounded retries; numerical POST inference is not automatically retried. Active external retrieval has a shared cap of eight and caches have entry/TTL limits. Python inference output and correlation/version identities are checked. Source/provider states are preserved.
- Ensembl sees batch-local identifiers rather than original sample/mutation IDs. Every transcript consequence is preserved in canonical annotation artifacts. Original persisted variants remain unchanged; annotation gaps are explicit.
- Pathway baseline uses unit mutation presence and weighted personalized PageRank, restart0.15. Gene seeds aggregate mutation counts; pathway score sums member mass. Mutation contributions use linearity and pass synthetic checks. Live networks are bounded/reduced, not genome-wide, and score/confidence are not invented clinical severity.
- Reference utilities verify REF, anchor supported explicitly declared unanchored alleles and left-align supported indels. They emit source mappings/derived VCF, not silent database updates. Automated HTTP derived-profile lineage and complete source-measurement reprocessing remain follow-up work.
- Genomic tracks retain categorical display colours but no arbitrary numeric impact-to-severity score.

## All eleven canonical modules

| Module | Implementation / tested state |
|---|---|
| annotations | Registered, real VEP canonical output, completed in live worker |
| signatures | Real service/adapter exists, registration gated off until matching FASTA/index and explicit enable; unavailable in actual worker run |
| pathways | Registered unit-seed PageRank baseline, completed through real Python and live bounded STRING/Reactome workflow |
| prediction | Unregistered; approved labels/task/features/trained model absent |
| explainability | Unregistered; compatible trained model/attribution absent |
| clonalEvolution | Registered infer+phylogeny, completed through real Param service |
| resistanceForecast | Registered real engine; completed with UNKNOWN/null in absence of matched quantitative evidence |
| simulation | Registered real engine; independent explicitly hypothetical child completed |
| clinicalEvidence | Existing grounded clinical pipeline retained; completed with real CIViC |
| knowledgeGraph | Registered canonical adapter merging available biological/annotation/pathway/clonal/clinical relationships |
| cohortComparison | Unregistered; compatible indexed cohort absent |

Graph IDs are namespaced, nodes/edges deterministic and references validated. Gene/protein encodes relationships are added only when the flat annotation contract establishes an unambiguous gene. Canonical pathway artifacts do not retain raw STRING PPI edges, so these are not reconstructed/fabricated in the merged graph. Structure records remain available from protein APIs; no unsupported canonical Structure node type was introduced. Trial nodes require actual integrated trial data and are not fabricated.

## APIs, aggregation and scenarios

Exact routes, payloads and Postman steps: `FRONTEND_API_HANDOFF.md`. Existing equivalent endpoints are reused. New resources include capabilities, summaries, canonical reports, graph artifacts, profile proteins/tracks and independent scenarios. All pass the same ownership boundary.

Reports read authoritative validated artifacts, avoid full mutation-profile reconstruction, preserve warnings and source/model versions, validate AnalysisResult and enforce 32MiB. Full artifact index is paginated and individual typed section retrieval is retained. Reused artifacts are identity-projected with source-analysis provenance, never overwritten. Frozen aggregate v1 completion semantics differ from selected-plan completion; runStatus/moduleStates preserve the selected plan and NOT_REQUESTED marks missing sections. Simulation is a typed sidecar.

Scenarios are separate durable analysis runs with parentAnalysisId, configuration, actual numerical artifacts and existing cancel/retry/SSE mechanisms. Hypothetical initial disjoint populations and rates must be supplied; CCF is not silently turned into exclusive population fractions. Canonical time arrays/relative-burden trajectories support fishplots and scenario comparison; clone-drug rows support unknown-aware heatmaps. JSON report export is implemented; PDF is not.

## Security hardening

Auth and immutable case ownership now protect cases, profiles/mutations, analyses/results, evidence, reports, scenario routes and SSE. Anonymous requests return401; inaccessible IDs return404; case listing and worker leases are owner-scoped. Ownerless legacy cases remain quarantined. No unrelated account is assigned historical records. Trusted internal services retain worker access.

JWTs require expected algorithm/type/signature, subject, integer issued-at/expiry, issuer and audience; invalid startup signing configuration fails before connecting. Local password scrypt is asynchronous. Google verification fails closed on missing client configuration, wrong audience/issuer/expiry/unverified email/linked subject and is bounded. Authentication errors now integrate with the central handler. Login limiting is bounded per process/IP; distributed limiting/revocation and clinical deployment certification remain outside this milestone. Bearer headers protect SSE; query-string JWTs are ignored. See `SECURITY_AND_ACCESS_CONTROL.md` for migration policy and limits.

## Automated validation

Baseline: 224 Node tests passed before implementation. Final Node: **235 passed**, 14 files. Python: **121 passed**, 2 explicit skips across the original and independent signature suites. Existing lint rules pass in Node/Python, including all original71 Python findings. Changes include import/dictionary cleanup, explicit ODE callback derivative binding, typed input errors compatible with ValueError, narrowed analysis-pipeline catches and importlib loader replacing trusted exec. Numerical model behavior was regression tested; no test suites were disabled.

Canonical Node and Python validation:28 schemas/66 fixture outcomes. Python dependency compatibility is checked with pip check and exact installed versions recorded. No multi-gigabyte genome/cohort assets were downloaded. Existing COSMIC GRCh38 matrix remains hash-verified and ignored by Git.

## Actual process and live checks

`backend/scripts/smoke-milestone.js` starts actual Express, independent Node worker, canonical scientific FastAPI, Param FastAPI and disposable MongoDB. Synthetic samples use public BRAF V600E/KRAS alleles plus explicitly synthetic VAF/CN/purity/multiplicities. Real external calls are made; no scientific fake production handler is substituted.

Observed:

- Real local registration201; owned case/upload/normalization/persistence succeeded.
- Second-user mutation retrieval404.
- Annotation, pathways, clonalEvolution, clinicalEvidence, resistanceForecast and knowledgeGraph all COMPLETED through worker and validated persisted artifacts.
- Signatures SKIPPED/MODULE_UNAVAILABLE; prediction SKIPPED/DEPENDENCY_FAILURE. Overall PARTIALLY_COMPLETED is correct.
- Canonical report200 and schema/semantic validation passed.
- Separate explicitly hypothetical simulation and prerequisites COMPLETED, canonical SimulationResult stored with parent reference.
- Bearer-authenticated SSE replay200 with snapshot/completion events.
- Python capability check correctly reported no reference builds/signatures/indel prediction models, and real pathway support.
- Corrected live TP53 Reactome mapping returned46 pathways. AlphaFold P04637 remained403. No restrictions bypassed.

Unit/regression tests separately cover schema failures, missing resources, delayed body timeout, retries, size limits, cancellation, SSE disconnect/reconnect, invalid JWT claims, wrong Google token policy, ownerless/cross-user access and graph endpoint validity. No actual positive Google sign-in was claimed without a real token.

## Scientific evaluation and remaining blockers

See `EVAL_REPORT.md`. Official-matrix spectrum benchmark:180 mixtures; mean exposure cosine0.861629, median0.978243,71.6667% >=0.90; target not achieved across mixtures. This is not full mutation-file/reference-genome recovery. Controlled synthetic clonality:6 cases, mean ARI0.9340866290 and matched accuracy0.9629629630. Neither is clinical validation.

Predictive lift, trained prediction/feature attribution, matched quantitative response cohorts, actual reference-genome signature recovery, indel signatures, calibrated pathway severity, genome-wide network coverage, complete reference-aware derived-profile lifecycle, PDF export, similar-tumour/literature/trial/counterfactual workflows remain unavailable or incomplete. Do not present UNKNOWN resistance or hypothetical simulations as patient response/treatment recommendations.

Frontend readiness: authenticated upload, queue/status/SSE, available module artifacts, bounded JSON report/graph, proteins/tracks and explicitly hypothetical scenarios can be integrated now using documented states. The complete mandatory MED-03 scientific/evaluation milestone cannot be declared finished until the above resource/model/target blockers are resolved.


## Push synchronization follow-up

Before publication, fetched and merged origin/main through `739ec18`, preserving the three teammate commits for standalone pathways/prediction, explanations/counterfactuals and verified Param demos. Git auto-merged the shared clonal services without conflicts. The original implementation/audit sections above describe the earlier `64caff5` baseline.

New `ml/pathways` and `ml/prediction` implementations, including the frozen METABRIC gene-panel model, are now present. They are not silently substituted for the canonical signature/pathway prediction task or enabled as new production handlers by this merge. Owner-reported study metrics and dataset prerequisites are documented in `ml/prediction/EVALUATION.md` and associated validation reports; this push did not reproduce the dataset-dependent evaluation.

Post-merge checks:235 backend tests,121 existing Python/signature tests and59 new standalone pathway/prediction tests passed (415 total). Six resource-dependent tests remain explicitly skipped. Node/Python lint and both contract validators pass. Eight style-only findings in the incoming Param demo generator were cleaned; its generated request payload fingerprint was identical before/after. All teammate implementations and demo assets were preserved.

## Cohort comparison follow-up

The previously unavailable `cohortComparison` slot now has a production research adapter. It compares a one-sample profile's observed gene symbols with imported cBioPortal datasets, aggregates repeat samples by patient and cancer type, excludes held-out patients, and reports overlap, recorded-gene burden, and per-profile-gene prevalence with Wilson intervals. It is not a cancerous/benign classifier; cohort availability, callability, and assay harmonization remain prerequisites/limitations. See `docs/ANALYSIS_MODULE_REGISTRY.md` and `docs/REFERENCE_DATA_SETUP.md`.
