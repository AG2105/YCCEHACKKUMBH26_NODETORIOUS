# Phase 0 architecture

This phase defines the backend foundation and cross-language exchange contracts. It does not execute analyses, ingest files, recommend therapies, or expose simulated results as real analyses.

```mermaid
flowchart LR
  Consumer --> Express[Express /api/v1]
  Express --> Mongo[(MongoDB)]
  Express -. planned validated requests .-> Anuj[Anuj FastAPI :8001]
  Express -. planned validated requests .-> Clonal[Clonal FastAPI :8002]
  Contracts[contracts/v1 JSON Schema] --> Express
  Contracts --> Anuj
  Contracts --> Clonal
```

Only health routes are registered today. Dotted service connections are planned, not implemented. Python services are not needed for Express startup or tests. MongoDB must connect before the HTTP listener opens.

## Boundaries

- `src/app.js`: side-effect-free application construction, middleware and health routes; injectable database state for tests.
- `src/server.js`: dotenv, Zod environment validation, database connection, listener lifecycle, SIGINT/SIGTERM shutdown (10-second cap).
- `src/config`: environment validation, structured logger and Mongoose connection.
- `src/contracts`: Ajv Draft 2020-12 loading plus cross-record semantic checks. JSON Schema in root `contracts/v1` is canonical; no duplicate Zod biological schemas.
- `src/modules`: independent ownership boundaries; placeholders contain no business logic.
- `src/clients`, `src/jobs`, `src/integrations`: reserved boundaries only; no calls or workers.
- Root contracts describe exchange payloads, not MongoDB persistence. No production collections are defined. Large mutation sets must eventually use separately stored records and paginated/chunked reads; MongoDB's document limit must not dictate biological payload semantics.

## Planned flow (not implemented)

Input validation → normalization with declared reference assembly → profile quality review → parallel annotation/signature/pathway/clonal modules → prediction and explainability → resistance research estimates and hypothetical simulations → evidence/graph/cohort aggregation → report. Dependencies and missing inputs will be explicit; a module cannot be reported successful when it fails or cannot run.

Each future module returns a typed `ModuleResult`. `AnalysisResult` preserves completed outputs and explicit failures; partial completion requires both successful and unavailable terminal modules. Research predictions are separate from source-attributed clinical evidence. No automated treatment recommendations are supported.

## Safety and observability

Pino logs allowlisted method, status, timing and request IDs. Do not add bodies, raw URLs/query strings, headers, raw database errors, environment values or genomic identifiers to logs. Request IDs are opaque correlation tokens and must not carry case/sample identifiers. Error responses never include raw exceptions or stacks. Legacy `/api/health` retains top-level fields; `/api/v1/health` uses the standard envelope. A database outage yields HTTP 503 and a degraded health payload; `success: true` means the health check was executed, not that the database is healthy.

CORS is currently permissive for development. Deployment policy and authentication are outside Phase 0.
