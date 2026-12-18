# Oncology backend — Phase 0

Node.js 22.13+, 24.x, or 26+ (matching the installed tooling), Express ES Modules, Mongoose. Only backend foundation and shared contracts are implemented; Python services are optional and no analysis endpoints exist.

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

## Phase 1 ingestion

Stateless inspect and normalize endpoints now support MAF/VCF/VCF.GZ plus supplementary CN CSV/TSV. See [ingestion guide](../docs/INGESTION.md). Run `npm run benchmark:ingestion` for synthetic performance checks. The test command runs Vitest foundation/ingestion tests and the existing biological contract suite under its original Node test runner.
