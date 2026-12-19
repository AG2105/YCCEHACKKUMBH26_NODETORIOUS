# HELIXA

HELIXA is a cancer genomics research workspace for HackKumbh MED-03. It connects uploaded mutation files to mutational signature analysis, biological pathways, tumour evolution, drug evidence and research simulations. The name matches the landing page, authentication screens and application workspace.

## What the platform does

| Area | Implemented workflow |
| --- | --- |
| Mutation ingestion | Inspect MAF, VCF and compressed VCF files, select samples, normalize variants, import copy-number segments and store profiles in MongoDB. |
| Mutational signatures | Build reference-aware mutation catalogs, fit signatures against verified COSMIC matrices and inspect reconstruction quality and signature recovery benchmarks. |
| Biological pathways | Explore pathway enrichment, NetworkX propagation baselines, protein interaction networks and source-linked annotations. A separate optional PyTorch Geometric module supports GNN development. |
| Tumour evolution | Estimate cancer cell fractions, group mutations into candidate clones and reconstruct conditional trees when the data support them. |
| Drug evidence and resistance | Connect molecular findings to published evidence and summarize paired quantitative assays. Missing measurements produce explicit unknown or unavailable results. |
| Digital Twin and experiments | Explore clone populations in the integrated Simulator, inspect mutated cells and trees, arrange drug experiments on the whiteboard and compare research trajectories. |
| Research workspace | Authenticated cases, profiles, queued analyses, progress events, results, reports, cohort comparisons and source-aware evidence views. |

Scientific results depend on the uploaded measurements, available reference resources and selected modules. A successful upload does not guarantee every analysis is available. Conditional trees are candidate explanations, and synthetic demos demonstrate software behavior rather than clinical accuracy.

## Architecture

```text
React / Vite workspace
        |
Node.js / Express API + analysis worker ---- MongoDB
        |
        +-- Scientific FastAPI service :8001
        |      signatures, pathways and research adapters
        |
        +-- Clonal FastAPI service :8002
               clonality, conditional phylogeny, assay response and simulation
```

The existing Node.js and MongoDB backend owns authentication, persistence and orchestration. Python services perform scientific computation through the versioned [JSON contracts](contracts/README.md). Results retain warnings and provenance; skipped and failed modules remain visible in the UI.

## Technology stack

- **Scientific computation:** Python 3.11, NumPy, pandas, SciPy, scikit-learn, NetworkX, SigProfilerAssignment, SigProfilerMatrixGenerator, pysam and pyfaidx.
- **Optional graph learning:** PyTorch and PyTorch Geometric, installed separately from the CPU baseline.
- **Services and validation:** FastAPI, Uvicorn, Pydantic, pydantic-settings, jsonschema and referencing.
- **Backend:** Node.js, Express and MongoDB.
- **Frontend:** React, Vite, Plotly, Cytoscape and Three.js with React Three Fiber; the Simulator and drug whiteboard live inside the same workspace.
- **Verification:** pytest, Ruff, Vitest, ESLint, TypeScript checks and Playwright.

Scientific inference uses computational modules. An assistant response is not a replacement for a computed scientific result.

## Local setup

For one Vercel project containing the frontend, API, queued worker and Python ML
inference, see [single-project Vercel deployment](docs/VERCEL_DEPLOYMENT.md).
Deploy from the repository root; MongoDB Atlas and private Blob storage provide
persistence. Scientific reference resources must be configured separately.

Use Node.js compatible with `backend/package.json` (22.13+, 24 or 26+) and Python 3.11. MongoDB must be installed or available through a reachable MongoDB URI. Bash is required for `start.sh`; on Windows use Git Bash.

From the repository root:

```bash
npm --prefix backend install
npm --prefix frontend install
python3.11 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements.txt
```

On Windows, create the environment with `py -3.11 -m venv ml/.venv`, then use `ml/.venv/Scripts/python.exe` in place of `ml/.venv/bin/python`. Biological packages such as pysam and SigProfiler may require Linux or WSL if Windows wheels are unavailable.

Local Python dependencies are in [ml/requirements.txt](ml/requirements.txt); the root [requirements.txt](requirements.txt) contains the smaller Vercel inference runtime. Core versions retain the recorded integration pins. PyTorch and PyTorch Geometric are optional; their separate install commands are documented in the local requirements. No model weights, genome downloads or database provisioning are performed by the launcher.

Create `backend/.env` from [backend/.env.example](backend/.env.example) if it does not already exist. Set `MONGODB_URI` and an unpredictable `JWT_SECRET` of at least 32 characters. Keep secrets in the ignored environment file. For custom ML settings, copy [ml/.env.example](ml/.env.example) to `ml/.env` if needed. Google sign-in requires matching frontend and backend client settings; email/password authentication is also available.

Start MongoDB, then launch the project:

```bash
bash start.sh
```

| Service | Launcher default |
| --- | --- |
| Frontend | http://127.0.0.1:5173 |
| Backend API | http://127.0.0.1:5000/api/v1 |
| Scientific ML health | http://127.0.0.1:8001/health |
| Clonal ML health | http://127.0.0.1:8002/health |

The launcher starts the API and worker together, both ML services and the frontend. Press Ctrl+C to stop it. `PORT`, `FRONTEND_HOST`, `FRONTEND_PORT`, `ML_SCIENTIFIC_PORT`, `ML_CLONAL_PORT` and `ML_PYTHON` override its defaults. It also sets the Vite proxy and ML service URLs for the launched processes.

To run processes separately, use `npm --prefix backend run ml`, `npm --prefix backend run dev` and `npm --prefix frontend run dev`. When using separate terminals, configure `VITE_API_PROXY_TARGET` to match the backend port; Vite's standalone default may differ from the launcher.

## Reference data and biological inputs

Signature inference needs the correct genome assembly, indexed FASTA and verified signature matrices. From the repository root, the existing reference installer can acquire the configured GRCh38 genome:

```bash
ml/.venv/bin/python ml/scripts/prepare_reference.py --download
```

This is a large download. See [reference resource setup](docs/REFERENCE_DATA_SETUP.md) for sources, verification, COSMIC resources and service readiness. Genomic resources and downloaded datasets are not bundled in Git.

Clonal inference needs supported allele measurements, measured tumour purity and local copy-number information. Mutation multiplicity must be supplied or inferred through the explicit supported model. These quantities cannot be recovered from coordinates alone. A single sample generally cannot establish ancestry or exclusive clone populations without additional assumptions. See [clonal integration](docs/CLONAL_INTEGRATION.md) for the accepted inputs and restrictions.

Resistance analysis can process source-backed paired assays. It does not provide a clinically calibrated resistance probability from a mutation list alone. Simulations use measured or explicitly hypothetical parameters and remain research scenarios. Cohort comparisons require compatible imported reference data and are descriptive.

## Using the workspace

1. Register or sign in, open **Research Cases** and create or select a case.
2. Upload a mutation file, inspect the detected samples and fields, and import the selected profile. Include a copy-number file and available biological metadata where applicable.
3. Inspect mutations and quality, then launch an analysis. The worker executes the requested modules and publishes their status and results.
4. Explore signatures, pathways, tumour evolution, evidence and the integrated Simulator. Review unavailable-input messages, provenance and uncertainty alongside the plots.
5. Use the drug whiteboard to create research experiments and compare available simulation results; export or retrieve reports through the existing backend workflow.

Examples are in [examples/clinical-inputs](examples/clinical-inputs). Synthetic clonal requests, expected JSON responses and the Postman collection are in [ml/demo/clonal](ml/demo/clonal/README.md). Import [Clonal.postman_collection.json](ml/demo/clonal/Clonal.postman_collection.json) into Postman and set its base URL to the clonal service. Demo values are synthetic and must not be presented as patient results.

## Verification

Run these from the repository root using the prepared Python environment:

```bash
npm --prefix backend run validate:contracts
npm --prefix backend run lint
npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run test:unit
npm --prefix frontend run build
ml/.venv/bin/python -m pytest ml/tests -q
node ml/scripts/check_demo_visuals.cjs
```

For browser tests, install Chromium with `npx --prefix frontend playwright install chromium`, then run `npm --prefix frontend run test:e2e`. Backend tests use disposable MongoDB instances and may need a supported MongoDB test binary or download access. Reference-dependent evaluations need their documented datasets and resource files. Passing synthetic tests does not establish independent biological or clinical validity. See [evaluation results](EVAL_REPORT.md) and [clonal validation](ml/docs/CLONAL_VALIDATION.md).

## Project layout and documentation

| Path | Purpose |
| --- | --- |
| `frontend/` | HELIXA interface, visualizations, Simulator and browser tests |
| `backend/` | API, authentication, ingestion, MongoDB persistence and analysis worker |
| `ml/` | Python services, scientific engines, demos, evaluation and tests |
| `contracts/` | Canonical schemas, fixtures and cross-field validation |
| `reference/` | Reference resource tooling and data integration |
| `examples/` | Example input files |
| `docs/` | Integration, architecture, access control and validation guides |
| `start.sh` | Local multi-service launcher |

Useful guides: [frontend workflow](frontend/README.md), [backend setup](backend/README.md), [Python service setup](ml/README.md), [architecture](docs/ARCHITECTURE.md), [module responsibilities](docs/MODULE_OWNERSHIP.md), [ingestion](docs/INGESTION.md), [orchestration](docs/ANALYSIS_ORCHESTRATION.md) and [security/access control](docs/SECURITY_AND_ACCESS_CONTROL.md).

HELIXA is a research platform. Its outputs do not establish a diagnosis or prescribe treatment.
