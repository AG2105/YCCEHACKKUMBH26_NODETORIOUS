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

Phases 3–5 analysis infrastructure: [orchestration/API guide](docs/ANALYSIS_ORCHESTRATION.md), [module registration and team handoff](docs/ANALYSIS_MODULE_REGISTRY.md), and [SSE events/reconnect](docs/ANALYSIS_EVENTS.md). Backend `npm run dev` and `npm start` launch the API and worker together; no separate worker command is needed. Production analytical handlers remain explicitly unavailable pending Phase 6 adapters; no synthetic scientific results are registered.

## Phase 6/7 backend integration

Run Express and its worker together from `backend/` with `npm start`. Configure a random `JWT_SECRET` of at least 32 characters; protect it in the existing ignored `.env`. Cases, profiles, analyses, SSE and reports now require bearer authentication and case ownership. Ownerless legacy cases are quarantined. See [security policy](docs/SECURITY_AND_ACCESS_CONTROL.md).

Start the real Python scientific/clonal adapters using [reference/service setup](docs/REFERENCE_DATA_SETUP.md). Signature inference remains disabled until a matching verified FASTA/index and COSMIC matrix are available. Prediction/explainability models remain unavailable without approved data/artifacts. The descriptive cohort-comparison module runs when a compatible cBioPortal cohort has been imported; it does not classify cancer status.

The [frontend API handoff](docs/FRONTEND_API_HANDOFF.md) documents upload, analysis, SSE, report and hypothetical simulation flows. The React app is in [frontend/](frontend/); see its [workflow guide](frontend/README.md). [Phase 6/7 report](docs/PHASE_6_7_REPORT.md) records implementation and validation; [EVAL_REPORT.md](EVAL_REPORT.md) records actual scientific metrics and unmet targets.
