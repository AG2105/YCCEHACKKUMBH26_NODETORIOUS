# OncoTrace AI · MED-03

## Integrated visualiser services

The application uses two canonical APIs: scientific analysis on `127.0.0.1:8001`
and clonality, resistance, and simulation on `127.0.0.1:8002`. From the repository root:

```sh
python3.11 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements-dev.txt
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

Setup uses the Python launcher with Python 3.11, a local virtual environment and pip. To install directly with an existing uv executable, use `uv venv --python 3.11 .venv` only for a new environment, then `uv pip install --python .venv/Scripts/python.exe -r requirements-dev.txt`. Activation is optional.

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

## Dependency groups

For a lightweight API-only environment, install requirements-api.txt with pytest. This supports the health, contract, parser validation and pipeline tests without any scientific packages.

requirements-api.txt includes approved jsonschema and referencing for canonical validation.

requirements.txt includes the API and CPU science libraries. requirements-dev.txt includes those and pytest. For optional packages use the same installer with a different requirements file. Keep the default environment lean.

- requirements-bio.txt contains pysam and both SigProfiler packages. Prefer a separate Linux environment with the core requirements if Windows wheels are unavailable. Check the selected release against the core constraints before use.
- requirements-torch.txt installs PyTorch. For CPU wheels use the PyTorch CPU index in a separate environment. Only then install requirements-pyg.txt for PyTorch Geometric.
- requirements-viz.txt provides Plotly. D3.js belongs in a future frontend integration. Neither is needed at startup.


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

## Development map

- app/api and app/schemas define the HTTP surface and shared types. app/core holds settings, logging and exceptions.
- app/engines separates preprocessing, signatures, pathways, prediction, clonal inference, resistance and evidence. Pending functions raise errors. Only the isolated propagation primitive is available for graph experiments.
- app/services coordinates stage outcomes. app/utils holds path inventory, serialization and seed utilities.
- data and models are ignored storage. See [dataset placement](docs/DATASETS.md). scripts contains setup, package checks and the explicit dataset guide.
- training and evaluation separate development folds from held-out scoring. Run `python run_eval.py --help` with the environment interpreter. Pending runs exit nonzero. Record verified results in ../EVAL_REPORT.md.
- tests uses a loopback Uvicorn server and synthetic data. notebooks is for exploration. Keep exports and private data out of version control.

See [architecture](docs/ARCHITECTURE.md), [tree](docs/TREE.md) and [editable work plan](docs/WORK_DIVISION.md). The merged team plan assigns Param clonality, resistance and simulation, and Anuj signature, pathway and prediction analysis. See [Param implementation](docs/PARAM_IMPLEMENTATION.md) for the separate canonical service on port 8002. Start on separate branches, agree on shared schema changes first and add fixtures alongside each implementation. Replace each skipped specification with a deterministic test as its engine becomes available.

The Node analysis registry now calls Param through the canonical HTTP adapters. See [integration and independent public-data audit](../docs/PARAM_INTEGRATION.md) for workflow configuration, isolated end-to-end tests, reproducible dataset acquisition and remaining clinical validation limits.
