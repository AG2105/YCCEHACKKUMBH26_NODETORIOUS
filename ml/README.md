# HELIXA - MED-03

## Integrated visualiser services

The application uses two canonical APIs: scientific analysis on `127.0.0.1:8001`
and clonality, resistance, and simulation on `127.0.0.1:8002`. From the repository root:

```sh
python3.11 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements.txt
npm --prefix backend run ml
```

On Windows use `ml/.venv/Scripts/python.exe`. `ML_PYTHON` can select another installed
environment. The launcher loads `ml/.env`, binds to loopback, limits BLAS threads,
and shuts both processes down together. The API and worker remain separate backend processes.

For GRCh38 SBS signatures, explicitly install the ~938 MiB public UCSC archive:

```sh
ml/.venv/bin/python ml/scripts/prepare_reference.py --download
```

The installer verifies the upstream archive checksum before decompressing and indexing.
The services detect `ml/data/reference/genome/hg38.fa` and its index automatically.
Other independently verified assemblies can be configured with `REFERENCE_FASTA_GRCH37`
and `REFERENCE_FASTA_GRCH38`. COSMIC matrices must pass the existing SHA-256 pins.
The backend registers signatures by default; `SIGNATURE_ML_ENABLED=false` explicitly disables it.
Readiness is checked live, including declared WGS input, matching reference, service health,
and valid clonal measurements. Missing measurements are never supplied automatically.

The original scaffold commands below are retained for scaffold tests; `app.main` is not
the canonical scientific API used by the website.

Research-only Python 3.11 service. It starts without a genome, cohort, checkpoint, CUDA or database. The Node.js application remains on port 8000 and owns MongoDB. No changes to the existing apps are required for local testing.

## Windows PowerShell

From the repository root run

```powershell
Set-Location .\ml
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
.\.venv\Scripts\python.exe -m pytest tests/ -v
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m app.main
```

Setup uses the Python launcher with Python 3.11, a local virtual environment and pip. To install directly with an existing uv executable, use `uv venv --python 3.11 .venv` only for a new environment, then `uv pip install --python .venv/Scripts/python.exe -r requirements.txt`. Activation is optional.

## Linux

```sh
cd ml
sh scripts/setup.sh
.venv/bin/python -m pytest tests/ -v
.venv/bin/python -m ruff check .
.venv/bin/python -m app.main
```

Run from ml. Configuration uses process variables over ml/.env over defaults. To customize, copy .env.example to .env only if absent. Restrict ML_HOST to 127.0.0.1 for local-only use. The default 0.0.0.0 binds all interfaces. Set ML_ALLOWED_ORIGINS to a comma-separated list of exact browser origins or an empty value. Debug enables Uvicorn debug logging. Keep secrets and patient data out of URLs and logs.

Open [Swagger](http://localhost:8001/docs), [health](http://localhost:8001/health) and [inventory](http://localhost:8001/api/v1/status). Swagger assets load from a CDN. Stop with Ctrl+C. The [API contract](docs/API_CONTRACT.md) distinguishes 501 pending work, 503 missing resources and 422 invalid inputs.

## Dependencies

Install `ml/requirements.txt` from the repository root. It combines API, contract validation, CPU science, biological processing, visualization and development dependencies. The root `requirements-ml.txt` and separate requirement groups have been removed.

The root `requirements.txt` is a separate inference-only dependency set for the
[single-project Vercel deployment](../docs/VERCEL_DEPLOYMENT.md). It excludes
training, visualization and development tools; local setup still uses this
directory's requirements.

Use Python 3.11. `pysam` and SigProfiler packages may require Linux or WSL when Windows wheels are unavailable; installation does not download genomic reference resources.

PyTorch and PyTorch Geometric remain optional so the NetworkX baseline can run without them. Their version ranges and separate install commands are recorded as comments in `requirements.txt`. Install PyTorch first using its CPU wheel index, then install PyTorch Geometric.

`requirements.txt` pins the core dependencies to the recorded integration versions and includes the biological, visualization and development dependencies. There is no separate constraints file.

## Node integration

Call from a Node runtime with fetch support. No MongoDB configuration enters Python.

```js
async function mlStatus() {
  const response = await fetch("http://127.0.0.1:8001/api/v1/status", {
    signal: AbortSignal.timeout(5000)
  })
  if (!response.ok) throw new Error(`ML status failed (${response.status})`)
  return response.json()
}
```

For future analysis, POST JSON using the documented schemas. Handle non-success responses before rendering results. Keep the service private. CORS is a browser policy and provides no authentication.

## Clonal inference

`POST /clonality/infer` keeps the baseline single-sample model; multi-sample profiles and advanced settings route to joint inference. `POST /clonality/joint-report` returns the canonical clonal result together with sample prevalences, read-count intervals and conditional topology support. For multiple samples, place `focusSampleId` in the first sample (by `sampleId`) under `metadata.clonality` to select which sample's prevalence is projected into the canonical clone fields. A single-sample request defaults its focus to that sample.

The Node ingestion API can build a multi-sample profile from an explicitly selected VCF/MAF cohort using `selectedSamples` (maximum 16) and `metadataBySample` (per-sample purity and metadata). Supply copy-number segments with matching sample IDs. Analysis parameters also accept `focusSampleId`, `inferMultiplicity`, `normalCopyNumbersBySample`, `normalCopyNumbersByMutation` and per-mutation `copyNumberStates`. `normalCopyNumbersByMutation` is keyed by sample ID and then mutation ID, for example `{"tumour":{"mutation-1":1}}`.

Joint inference requires one genome build, positive purity and allele counts for every represented locus in every sample. Missing observations are not treated as zero. Each locus needs local total copy number, either on the mutation or from exactly one covering segment. Multiplicity can be supplied under `metadata.clonality.mutationMultiplicities` or inferred by setting `inferMultiplicity` to `true`; genotype alternatives use a uniform discrete prior and remain visible in the report. Subclonal copy-number mixtures use `copyNumberStates` keyed by mutation ID, with each state specifying its fraction, total copy number and mutation multiplicity. X/Y observations require sample-specific `normalCopyNumbers` (`X` and/or `Y`); `normalCopyNumbersByMutation` can override loci such as pseudoautosomal regions.

The joint engine is bounded to 16 samples, 5,000 loci and 7 inferred clones. Reported CCF intervals condition on fixed purity and supplied copy-number assumptions; topology support conditions on fixed cluster membership and is not calibrated ancestry confidence. Unique feasible trees and exclusive fractions are model-conditional, not independent biological validation. Patient-level CCF accuracy and biological ancestry still require appropriately matched external ground truth; this service does not claim either has been established.

## Development map

- app/api and app/schemas define the HTTP surface and shared types. app/core holds settings, logging and exceptions.
- app/engines separates preprocessing, signatures, pathways, prediction, clonal inference, resistance and evidence. Pending functions raise errors. Only the isolated propagation primitive is available for graph experiments.
- app/services coordinates stage outcomes. app/utils holds path inventory, serialization and seed utilities.
- data and models are ignored storage. See [dataset placement](docs/DATASETS.md). scripts contains setup, package checks and the explicit dataset guide.
- training and evaluation separate development folds from held-out scoring. Run `python run_eval.py --help` with the environment interpreter. Pending runs exit nonzero. Record verified results in ../EVAL_REPORT.md.
- tests uses a loopback Uvicorn server and synthetic data. notebooks is for exploration. Keep exports and private data out of version control.

See [architecture](docs/ARCHITECTURE.md), [tree](docs/TREE.md) and [editable work plan](docs/MODULE_SCOPE.md). The merged team plan assigns Clonal clonality, resistance and simulation, and Anuj signature, pathway and prediction analysis. See [Clonal implementation](docs/CLONAL_IMPLEMENTATION.md) for the separate canonical service on port 8002. Start on separate branches, agree on shared schema changes first and add fixtures alongside each implementation. Replace each skipped specification with a deterministic test as its engine becomes available.

The Node analysis registry now calls Clonal through the canonical HTTP adapters. See [integration and independent public-data audit](../docs/CLONAL_INTEGRATION.md) for workflow configuration, isolated end-to-end tests, reproducible dataset acquisition and remaining clinical validation limits.
