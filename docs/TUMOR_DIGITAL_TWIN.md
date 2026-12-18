# Interactive Tumor Digital Twin

From frontend, run `npm ci` and `npm run dev -- --host 127.0.0.1`. Sign in, open an analysis and select Simulator. Use the in-page data source selector for the synthetic development example. The public demo contains synthetic inputs and five saved Python simulation outputs. It works without a database. Regenerate from the repository root with the existing ML environment in PowerShell.

~~~powershell
$env:PYTHONPATH = "$pwd/ml"
ml\.venv\Scripts\python.exe -m ml.scripts.twin_demo
~~~

## Live workflow

Start the normal authenticated Node API, MongoDB, analysis worker and Param's clonal service. Vite proxies /api to port 8000 unless VITE_API_PROXY_TARGET is set. Configure CLONAL_ML_SERVICE_URL on the worker for the actual clonal service, which defaults to port 8002. See [Param integration](PARAM_INTEGRATION.md) for upload requirements and a sample analysis configuration. The default clinical-only analysis cannot supply clonal results.

Open Simulator for an analysis at `/app/analyses/<analysisId>/simulator`. The old Digital Twin route redirects here. The adapter retrieves completed module artifacts, sample metadata and paginated mutation rows. A valid simulation can supply the exclusive starting masses if the clonal result lacks them. A baseline with only overlapping CCF values is unavailable. Live failures never load the synthetic fixture.

Use Configure hypothetical treatment to enter a unique scenario name, duration, growth rate for every clone and drug-specific kill rates per day. Add phases for switches and rotations. Unscheduled intervals have no treatment. An entirely untreated rerun needs a prior resistance configuration with drug IDs. Submit to POST /api/v1/analyses/:analysisId/simulations. The worker recomputes dependencies using the parent clonal settings. The page polls the child status and retrieves its simulation artifact. Comparison rejects different starting masses, clone IDs or incompatible time units. Submitted scenarios are selectable in the current page session. Reloading the page resets that list. Worker runs persist separately.

## Explore

Drag to rotate, scroll or pinch to zoom, and right-drag or use two fingers to pan. Reset restores the camera. Section reveals an internal half-volume. Select cells, tree entries, chart bands or population rows to inspect or isolate a clone. Show all restores visibility. Use the timeline, phase labels, speed selector and comparison dropdown. Scenario comparisons stop at the shorter horizon. The charts follow the active scenario. The left view supplies the comparison reference.

A stable jittered lattice and a warped angular ordering assign representative cells. Largest-remainder allocation rounds the modeled shares to the cell budget. Tiny populations may have zero cells and remain selectable in the list. Positions are illustrative. The same cube-root volume scaling and framing apply to both comparison views. Changing quality regenerates the lattice. Hiding a population never renormalizes the scientific results. Intermediate times interpolate burdens linearly. A supported assay ratio alone does not classify a clone as resistant. No clone-level resistance class is present in the current response contract.

## Verification

Run npm run lint, npm run typecheck, npm run build and npm run test:e2e in frontend. Set PLAYWRIGHT_CHANNEL=chrome to use installed Chrome. Backend verification uses the clonalPipeline integration test with isolated MongoDB and Python. The Chrome live-route test mocks the authenticated HTTP contracts. The upload and worker test separately exercises real services. A continuous browser-to-worker patient workflow has not been measured.

Observed in headless Chrome with software WebGL on this machine, initial rendering ran at about 3 FPS. Adaptive quality reduced the budget from 2,800 to 800, with about 4 FPS per comparison view. JS heap snapshots were roughly 96 MB initially and 101 MB in comparison. These are short samples, not GPU measurements or a leak test. Hardware-accelerated performance remains unverified. The lazy Three.js and Plotly chunks trigger build size warnings. WebGL fallback retains the numerical and chart views. This feature is for illustrative research use only.
