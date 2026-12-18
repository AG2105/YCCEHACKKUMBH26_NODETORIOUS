# Oncology backend — Phase 0

Node.js 22.13+, 24.x, or 26+ (matching the installed tooling), Express ES Modules, Mongoose. Includes ingestion, persistence, queued analysis orchestration, biological integrations, and a registered clinical evidence pipeline. Python analytical services remain separate.

```sh
cd backend
npm install
cp .env.example .env # only for a new checkout; never overwrite existing credentials
```

Set MONGODB_URI in `.env`; keep it out of version control. PORT defaults to 5000, NODE_ENV to development. ML service URLs and timeout are documented in `.env.example`; no calls are made. Zod validates environment configuration at startup.

```sh
npm run dev
npm start
npm test
npm run test:watch
npm run lint
npm run validate:contracts
```

Tests and contract checks do not connect to MongoDB. App tests use an injected database-state reader. Startup requires a reachable MongoDB instance and waits up to 30 seconds for selection. SIGINT/SIGTERM stop accepting requests and disconnect MongoDB, with a 10-second shutdown cap. If a port is occupied, set another PORT; do not stop unrelated processes.

```sh
curl http://localhost:5000/api/v1/health
```

Healthy response: HTTP 200, `success: true`, data with status `ok`, database `connected`, timestamp, and requestId. Disconnected health is HTTP 503. Legacy `/api/health` retains its top-level fields. Request IDs are returned as X-Request-ID; never include patient identifiers in them.

The app has Helmet, CORS, 1 MiB JSON/form parsing, Pino safe request logging and standard JSON errors. CORS remains permissive for development. No bodies, URLs, headers, raw exception details or genomic records belong in logs. Morgan remains installed from the initial scaffold but Pino replaces its middleware.

See [architecture](../docs/ARCHITECTURE.md), [ownership](../docs/TEAM_OWNERSHIP.md), [API contracts](../docs/API_CONTRACTS.md), and [shared schema guide](../contracts/README.md). Root contracts must be shipped with the backend; deployment packaging is outside Phase 0. No production database models, file ingestion, ML implementations, background workers or biological integrations are included.

## Clinical evidence (Nisarg)

CIViC lookup is available at `POST /api/v1/evidence/lookup`; schemas at `GET /api/v1/evidence/contracts`. Run `npm run evidence:lookup -- examples/evidence-request.json` without MongoDB. See [module documentation](src/modules/evidence/README.md) for matching semantics, snapshots, and integration contracts.
## Phase 1 ingestion

Stateless inspect and normalize endpoints now support MAF/VCF/VCF.GZ plus supplementary CN CSV/TSV. See [ingestion guide](../docs/INGESTION.md). Run `npm run benchmark:ingestion` for synthetic performance checks. The test command runs all backend suites with Vitest, including the biological contract suite converted by its owner.

## Phase 2 persistence

Case management and persistent profile uploads are available under `/api/v1/cases` and `/api/v1/profiles`. See [persistence, Postman and recovery guide](../docs/PERSISTENCE.md). This unauthenticated phase is restricted to controlled local development with synthetic/public research data, not real patient data. `.env` remains local; the example lists new batch/reconstruction limits.

`npm test` now starts an isolated real MongoDB for persistence tests (first use may download a binary); existing stateless tests remain DB-free. Run `npm run smoke:persistence` and `npm run benchmark:persistence` against disposable local instances; neither loads your application database credentials. No case/profile persistence is added to the stateless ingestion service.

## Phases 3–5 analyses

Create queued runs from READY profiles using `POST /api/v1/profiles/:profileId/analyses`. `npm run dev` and `npm start` launch both the API and analysis worker; no second terminal is needed. Use `npm run worker` only when intentionally managing the worker separately. See [orchestration/API and recovery](../docs/ANALYSIS_ORCHESTRATION.md), [registry handoff](../docs/ANALYSIS_MODULE_REGISTRY.md) and [SSE reconnect](../docs/ANALYSIS_EVENTS.md). The production registry now registers the clinicalEvidence pipeline adapter; other modules without compatible handlers report explicit skips. `npm run smoke:analysis` runs isolated API/worker/SSE tests; `npm run benchmark:orchestration` uses only an explicit synthetic disposable harness. No authentication was added; controlled synthetic/public research data only.

## Integrated profile clinical evidence pipeline

Stored READY profiles can now run through missing-field Ensembl annotation and CIViC lookup automatically. See [pipeline and Postman guide](../docs/CLINICAL_PIPELINE.md). The production worker registers the `clinicalEvidence` module using this adapter; the remaining analytics modules still require their own contract-compatible handlers. Vedansh's annotation, pathway, protein, biological graph and genome-browser routers are mounted in the app.

### Integrated scientific services and protected resources

All versioned resource/reference routes require bearer authentication; health and sign-in remain public. Configure `JWT_SECRET` with >=32 unpredictable characters before startup. Existing ownerless synthetic cases are quarantined rather than automatically assigned. `npm start` starts the API and worker together with the same production registry.

See [frontend API handoff](../docs/FRONTEND_API_HANDOFF.md), [reference/Python setup](../docs/REFERENCE_DATA_SETUP.md), [security](../docs/SECURITY_AND_ACCESS_CONTROL.md) and [milestone limitations](../docs/PHASE_6_7_REPORT.md). JSON reports are available under `/api/v1/analyses/:analysisId/report`; simulations are independent child analyses. Runtime provider/readiness failures remain explicit.

`MED03_PYTHON=/path/to/tested/python node scripts/smoke-milestone.js` starts real isolated API/worker/Python processes, uses disposable MongoDB and public reference variants, checks ownership/results/SSE and runs an explicitly hypothetical scenario. It makes live scientific API calls; it never uses your configured MongoDB database. Override Python using the tested environment, and run from this directory or repository root with the corresponding script path.
