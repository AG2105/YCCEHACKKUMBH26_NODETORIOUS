# Param analysis integration

The existing Node.js and MongoDB stack now registers clonalEvolution, resistanceForecast and simulation through backend/src/modules/analysis/clonal.adapters.js. Actual computations are made by HTTP calls to the Python service. Shared v1 schemas and backend output publication rules are preserved.

## Run the application

Prepare Python from ml using scripts/setup.ps1 or setup.sh. Then start the canonical service.

```powershell
cd ml
.\.venv\Scripts\python.exe -m uvicorn app.clonal_main:app --host 127.0.0.1 --port 8002
```

From backend, use the existing .env and MongoDB configuration. Confirm CLONAL_ML_SERVICE_URL=http://127.0.0.1:8002 and ML_REQUEST_TIMEOUT_MS=120000. Run npm start in one terminal and npm run worker in another. Set PORT=8000 for the requested Node port. No database connection details enter Python.

Create a case and upload a MAF/VCF plus a copy-number CSV through POST /api/v1/cases/:caseId/profiles. Preserve declared assembly and provide measured tumour purity in upload options metadata. Multiplicity must be explicitly supplied at analysis time or already in sample metadata. This service does not infer missing purity, copy number or allele multiplicity.

POST /api/v1/profiles/:profileId/analyses with the configuration in backend/examples/param-analysis.json. That example is entirely hypothetical, using clone-1 and clone-2 as expected for the synthetic demo. Real analyses need the actual inferred clone IDs and explicit measured or hypothetical parameters. The worker must be running for queued jobs to execute.

Poll /api/v1/analyses/:analysisId/status or use the existing events endpoint. Retrieve /api/v1/analyses/:analysisId/results/clonalEvolution, resistanceForecast or simulation.

## Module behavior

- clonalEvolution accepts mutationMultiplicity as an explicitly declared common assumption, or mutationMultiplicities keyed by normalized mutation IDs. It calls inference and then conditional tree reconstruction by default. The stored profile remains unchanged. Readiness requires a single sample, VAF, purity, local copy numbers and multiplicities.
- resistanceForecast accepts drugIds. Canonical evidence comes from the optional clinicalEvidence artifact when that module is selected. Quantitative assays must already be in the profile's sample metadata with matching source, molecular and disease context. Without measurements, results contain UNKNOWN scores with explicit warnings.
- simulation requires scenarioConfiguration, hypotheticalTherapySchedule, timePoints and timeUnit=days. It requires clonal exclusive population fractions and a resistance result. Hypothetical parameters remain labelled as such. In assay-derived mode, the adapter constructs the canonical resistance request from the stored profile and dependency artifacts, so callers do not duplicate full profiles in configuration.
- Missing prerequisites skip honestly. Invalid outputs cannot be published as successful artifacts. Transport failures are sanitized. Deadlines, cancellation and response-size caps are enforced.
- Scientific dependency outputs carry analysis IDs. A retry reruns identity-bound upstream modules, preserving original artifacts, instead of relabelling old results. Evidence records without analysis identity can retain their original source provenance.

## Integrated regression test

The test uses the existing mongodb-memory-server dependency, a temporary isolated database, a real Python child process on an automatically allocated port, real multipart upload and the actual worker/client/algorithm chain. No handler returns fixture predictions.

From backend on this machine, the installed MongoDB binary can avoid another download.

```powershell
$env:MONGOMS_SYSTEM_BINARY = "C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe"
$env:MONGOMS_VERSION = "8.3.3"
$env:MONGOMS_RUNTIME_DOWNLOAD = "false"
$env:PARAM_TEST_PYTHON = (Resolve-Path ../ml/.venv/Scripts/python.exe).Path
npm exec -- vitest run tests/clonalClient.test.js tests/clonalPipeline.test.js
```

Use your installed MongoDB binary path/version on other machines. Alternatively the existing test dependency can download its supported binary. npm ci can use MONGOMS_DISABLE_POSTINSTALL=1 to defer that download.

The pipeline tests verify all three stored artifacts, missing-purity handling, profile immutability and dependency identity across retries. The example upload is synthetic and cannot establish clinical accuracy.

## Independent public data

Run from ml.

```powershell
.\.venv\Scripts\python.exe scripts/fetch_param_validation.py
.\.venv\Scripts\python.exe -m evaluation.validate_public_data --output tmp/public-validation.json
```

The downloader verifies commit-pinned URLs, sizes and SHA-256 hashes. It fetches about 245 KB and never runs at startup. Raw research tables and verified_drug_measurements.json remain under ignored data/validation/param. Existing files are verified, not silently replaced.

See PARAM_PUBLIC_DATA_VALIDATION.json for observed aggregate results and source metadata.

The SciClone publication companion contains a real AML case with read counts and model-derived clustering labels. On 804 eligible mutations, the one-dimensional primary-sample algorithm selected three groups versus five in the published multisample reference. Adjusted Rand agreement was 0.5042443785859014. This is an independent biological-data comparison, but it is not CCF or true-clone accuracy. Measured purity and mutation multiplicity are not supplied, so no such values were invented.

The GRcalculator Heiser companion table contains real paired drug-response observations. Excluding nonmalignant cell lines left 1,044 rows, 48 cancer cell lines and 432 dose/cell-line groups. All paired geometric-mean population ratios were independently checked algebraically. The local export preserves controls, treated values, initial counts, biological replicate labels and source hashes.

The selected table lacks duration and explicit concentration units. Those remain null and rateCalibrationReady=false. Cell-line observations are not assigned to patient clones. A clinically calibrated predictor and real patient-clone therapy rates remain unsupported by these sources. They require appropriate matched measurements and independent outcome validation.

Source repositories do not provide a clear dataset-specific redistribution grant in the inspected metadata. Raw datasets are not bundled. Review original publication and provider terms before redistribution. Software-source hashes authenticate retrieved bytes, not biological truth or clinical utility.


## Observed verification

The full backend run passed 263 tests across 19 files. This includes actual multipart upload, isolated MongoDB persistence, the Python HTTP service, worker publication, missing-input behavior and safe dependency re-execution on retry.

The merged ML suite, including signature tests, passed 121 tests with five existing skips for pending recovery checks or unavailable reference datasets. Canonical validation passed 28 schemas and 66 shared fixtures. Changed JavaScript and Python files passed ESLint and Ruff. npm ls and pip check found no dependency conflicts.

Existing Windows test-fixture URL paths were corrected using fileURLToPath. The cross-language persistence test now supports PARAM_TEST_PYTHON and the existing local ML virtual environment, with a bounded integration-test startup timeout. Assertions were retained. The dedicated worker smoke test allows a bounded 15-second startup window under concurrent suite load. Python test imports and the SBS96 fixture path work when tests run from the ml directory.
