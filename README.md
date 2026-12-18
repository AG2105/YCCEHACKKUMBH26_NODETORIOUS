# YCCEHACKKUMBH26_NODETORIOUS

Phase 1 stateless mutation ingestion is available in the backend. See [ingestion setup, API examples and team handoff](docs/INGESTION.md).

```sh
cd backend
npm install
npm test
npm run benchmark:ingestion
```

POST `/api/v1/ingestion/inspect` or `/api/v1/ingestion/normalize` with multipart `file` (MAF/VCF/VCF.GZ), optional `copyNumber` CSV/TSV, and JSON `options`. No analysis or database persistence is performed.

Phase 2 case management and MongoDB profile persistence: [setup, API/Postman walkthrough, consistency and recovery](docs/PERSISTENCE.md). Run backend `npm run smoke:persistence` for an isolated database smoke check and `npm run benchmark:persistence` for synthetic persistence benchmarks. Authentication is not implemented; use controlled local synthetic/public-data development only.

Phases 3–5 analysis infrastructure: [orchestration/API guide](docs/ANALYSIS_ORCHESTRATION.md), [module registration and team handoff](docs/ANALYSIS_MODULE_REGISTRY.md), and [SSE events/reconnect](docs/ANALYSIS_EVENTS.md). Start the backend worker separately with `npm run worker` from backend. Production analytical handlers remain explicitly unavailable pending Phase 6 adapters; no synthetic scientific results are registered.
