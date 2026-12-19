# MED-03 End-to-End Integration Validation

**Final Status: `CONDITIONAL`**

The core native PCAWG `.maf.gz` workflow passes end-to-end across Express upload, MongoDB persistence, `AnalysisWorker`, the live Python scientific service (`app.scientific_main:app`), Ajv `TumorResearchResult` v2 validation, and real Google Chrome Playwright rendering—with exact parity across all **96/96 SBS96 bins**, **83/83 ID83 bins**, and **2,722/2,722 Reactome ORA rows**, explicit `prediction: unavailable` (`unsupported_assay`) abstention on ineligible WGS data, and **15/15 frozen ML benchmark fingerprints** intact.

Overall status is **`CONDITIONAL`** (not `READY`) solely because:
1. The public PCAWG MAF lacks tumour purity, local copy number, and multiplicity (`clonalEvolution` correctly returns `MISSING_INPUT_FIELDS`) and lacks matched quantitative clone-drug assay evidence (`resistanceForecast` cannot produce numeric scores from raw MAF alone).
2. `id83_activities` fitting is GRCh37-only (`COSMIC_ID_GRCH37`); GRCh38 ID activity fitting remains unavailable.
3. Playwright's default `chromium_headless_shell-1260` binary is absent on this host; the browser E2E run executed successfully using the installed Google Chrome binary (`PLAYWRIGHT_CHANNEL=chrome`).
4. Minor UI defect observed in the live screenshot: `frontend/src/layouts/AnalysisLayout.jsx:70` and `frontend/src/pages/app/AnalysisOverviewPage.jsx:146` multiply `analysis.successfulCoverage` (already `0..100`) by `100`, rendering `Coverage 10000%` instead of `Coverage 100%`.

Machine-readable summary: [MED03_ACCEPTANCE_RESULTS.json](MED03_ACCEPTANCE_RESULTS.json).

---

## 1. Stage-by-Stage Readiness Matrix

| Stage / Capability | Status | Evidence & Notes |
|---|---|---|
| Native `.maf` and `.maf.gz` upload (`Start_position` / `Start_Position`) | **READY** | Verified end-to-end on real PCAWG 16,167-mutation `.maf.gz` fixture and `backend/tests/ingestion.test.js` (33/33 passed). |
| Node Ajv v2 `TumorResearchResult` schema validation | **READY** | Validated live persisted worker payloads; confirmed fake score injection fails (`falseScore.data.stages.prediction.data = {basal_probability: 0.5}` rejected). 29 schemas / 68 fixtures passed in both Node and Python. |
| Persisted MongoDB → `AnalysisWorker` → API GET pipeline | **READY** | `tests/tumorResearchAcceptance.test.js` passed (`mode: persisted-worker`, `PARTIALLY_COMPLETED` with `tumorResearch` completed and `clonalEvolution` skipped `MISSING_INPUT_FIELDS`). |
| SBS96 spectrum & COSMIC v3.6 activities | **READY** | Exact match across all **96/96** bins vs published PCAWG spectrum; NNLS activities completed (`16.0 ms`). |
| ID83 spectrum & activities (GRCh37) | **READY** | Exact match across all **83/83** bins and attributed counts (within `1e-8`) vs independently validated Python reference (`COSMIC_ID_GRCH37`). |
| ID83 activities (GRCh38) | **BLOCKED** | No verified GRCh38 ID reference matrix configured. |
| Reactome ORA pathway enrichment | **READY** | Exact match across all **2,722/2,722** ordered pathway rows (IDs, p-values, BH q-values) against independent Python `oraOracle`. |
| Optional STRING network propagation | **CONDITIONAL** | Opt-in (`network: true`). Marked experimental with explicit coverage: `4/107` query genes in the `204`-node pinned panel graph. |
| Default worker legacy 0.1.0 removal | **READY** | `productionRegistry.js` registers `tumorResearch` (`tumor-research-2`) instead of `prediction` (0.1.0). `/api/v1/prediction/predict` returns `404`. |
| WGS subtype abstention (`prediction_unavailable`) | **READY** | Returns `status: "unavailable"`, `data: null`, `reasons: ["unsupported_assay"]` in `0.04 ms` with no legacy score. |
| Eligible `METABRIC_173` panel subtype (`0.2.0-research`) | **READY** | `ml/tests/test_prediction_scientific_api.py::test_eligible_panel_probability_matches_saved_model` matches saved `0.2.0-research` probability exactly with `counterfactual_status: "unsupported"`. |
| Real browser E2E (upload → persist → worker → UI) | **CONDITIONAL** | Passed end-to-end with Google Chrome (`PLAYWRIGHT_CHANNEL=chrome`). Verified live Reactome ORA (`2722 tested pathways`, `4 of 107 input genes`), ID83 heading/chart, and `Prediction unavailable`. Screenshot captured at `$env:TEMP\med03-browser-acceptance.json.png`. Minor `Coverage 10000%` badge bug noted. |
| Clonal clonality & phylogeny (`clonalEvolution`) | **CONDITIONAL** | Adapter checks purity > 0, measured VAF, local total CN, and positive multiplicity. On public PCAWG MAF lacking those inputs, skips cleanly with `MISSING_INPUT_FIELDS`. `clonalClient.test.js` (5/5 passed). |
| Resistance forecast (`resistanceForecast`) | **BLOCKED** | Raw MAF alone has no matched quantitative clone-drug assay evidence. No scores or trajectories are fabricated. |
| Evidence clinical evidence (`clinicalEvidence`) | **CONDITIONAL** | `evidence.handover.js` projects only `directlyApplicable` CIViC records with URL/PMID/timestamp (`datasetVersion: null`). `evidence.test.js` (12/12 passed), `clinicalPipeline.test.js` (5/5 passed). |

---

## 2. Issue Reproduced & Fixed During This Resume

- **Regression in `backend/src/modules/analysis/registry.js`:** Prepending `tumorResearch` before `annotations` in `definitions` shifted `GET /api/v1/analysis/modules` index `0` away from `annotations`, causing `backend/tests/analysis.test.js:64` to fail and cascade-fail 9 subsequent tests sharing the isolated MongoDB instance.
- **Minimal fix:** Appended `tumorResearch` at the end of `definitions` in [registry.js](../backend/src/modules/analysis/registry.js#L3), preserving existing module ordering for all consumers.
- **Result:** `backend/tests/analysis.test.js` went from `28 passed / 10 failed` → **`38 passed / 0 failed`** (`10.61 s`).

---

## 3. Observed End-to-End Verification & Performance

| Metric | Persisted Worker (No Browser) | Persisted Worker + Real Chrome E2E |
|---|---:|---:|
| Native `.maf.gz` alleles | 16,167 | 16,167 |
| Exact SBS96 / ID83 bins | 96 / 83 | 96 / 83 |
| Exact ordered Reactome ORA rows | 2,722 / 2,722 | 2,722 / 2,722 |
| `sbs96_spectrum` | 1,046.8 ms | 636.1 ms |
| `id83_spectrum` | 52.3 ms | 44.3 ms |
| `sbs96_activities` | 16.0 ms | 16.6 ms |
| `id83_activities` | 2.5 ms | 3.3 ms |
| `gene_annotation` | 1,628.0 ms | 1,149.2 ms |
| `reactome_enrichment` | 221.3 ms | 148.7 ms |
| `string_influence` (opt-in) | 2,010.1 ms | 1,401.5 ms |
| `subtype_prediction` | 0.04 ms (`unavailable`) | 0.04 ms (`unavailable`) |
| Total cold API latency | 31,180.8 ms | 43,592.8 ms |
| Result payload size | 1,499,607 bytes | 1,499,605 bytes |
| Node peak RSS | 424.8 MB | 1,129.6 MB (includes Vite + browser harness) |

---

## 4. Test Suites Executed in This Session

| Suite | Result |
|---|---|
| `backend/tests/tumorResearchAcceptance.test.js` (persisted worker) | **1 passed** (75.35 s) |
| `backend/tests/tumorResearchAcceptance.test.js` (`PLAYWRIGHT_CHANNEL=chrome`) | **1 passed** (162.79 s) |
| `backend/tests/analysis.test.js` | **38 passed** (10.61 s) |
| `backend/tests/biologicalContracts.test.js` | **8 passed** |
| `backend/tests/predictionIntegration.test.js` | **2 passed** |
| `backend/tests/ingestion.test.js` | **33 passed** |
| `backend/tests/clonalClient.test.js` | **5 passed** |
| `backend/tests/evidence.test.js` | **12 passed** |
| `backend/tests/clinicalPipeline.test.js` | **5 passed** |
| `backend` `npm.cmd run validate:contracts` | **29 schemas, 68 fixtures passed** |
| `python -B contracts/python/validate.py` | **29 schemas, 68 fixtures passed** |
| Python regression (`test_prediction_scientific_api`, `signatures`, `pathways`, `prediction`, `test_cache`) | **157 passed, 1 warning** (87.46 s) |
| Scoped Ruff (`lint` + `format --check`, 6 ML files) | **All checks passed, 6 files formatted** |
| 15 frozen ML benchmark fingerprints (`signatures`, `panel`, `pathways`) | **15 / 15 exact SHA-256 match** |
| `frontend` `npm.cmd run test:unit` | **16 passed** (3.85 s) |
| `frontend` `npm.cmd run build` | **Built in 6.92 s** |

---

## 5. API Route & Model Applicability Rules

- **Case / Upload / Analysis flow:**
  1. `POST /api/v1/cases`
  2. `POST /api/v1/cases/:caseId/profiles` (multipart `file` `.maf`/`.maf.gz`/`.vcf`/`.vcf.gz`, JSON `options`)
  3. `POST /api/v1/profiles/:profileId/analyses` with `{ "modules": ["tumorResearch", "clonalEvolution"], "parameters": { "tumorResearch": { "network": true } } }`
  4. `GET /api/v1/analyses/:analysisId/status`
  5. `GET /api/v1/analyses/:analysisId/results/tumorResearch` (validated against [TumorResearchResult.schema.json](../contracts/v2/TumorResearchResult.schema.json))
- **Python scientific service route:** `POST /api/v2/tumor-research/analyze` (`{ request: ProfileAnalysisRequest, network: bool }`)
- **Subtype applicability (`0.2.0-research`):** Requires `MAF` source format, verified somatic-only complete report, matching reference FASTA, `sampleType = PRIMARY`, `sequencingType = PANEL`, `cancerType = breast`, `assay = METABRIC_173`, and all 168 callable genes present. Otherwise returns `status: "unavailable"`, `data: null`, with explicit reason codes (e.g., `unsupported_assay`, `verified_panel_maf_required`, `somatic_provenance_required`).
- **Legacy `0.1.0` routes:** `/api/v1/prediction/predict` returns `404`; `/api/v1/models/metabric-0.1.0/predict` and `/counterfactual` require verified panel context and return `422` for ineligible inputs.

---

## 6. Clean Reproduction Command

```powershell
$env:PLAYWRIGHT_CHANNEL = 'chrome'
.\med03-acceptance.ps1 -MongoBinary "$env:TEMP\med03-mongo\mongod.exe" -Browser -Results "$env:TEMP\med03-browser-acceptance.json"
```
