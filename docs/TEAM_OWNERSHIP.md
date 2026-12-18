# Team ownership

| Member | Scope and directories | Expected future deliverables |
|---|---|---|
| Pallav | Backend config, middleware, models, clients, contracts adapter, jobs; modules ingestion, cases, analysis, reports | Ingestion/storage/orchestration/API integration after Phase 0 |
| Anuj | Independent Python signature/pathway/prediction service; backend modules pathways, similarity | Signature, pathway, prediction, explanation and counterfactual contract payloads with model/catalog versions |
| Param | Independent Python clonality/resistance/simulation service | Clonal tree, resistance rows and research simulation payloads with assumptions and uncertainty |
| Vedansh | Backend modules genomics, annotations, proteins, genome-browser | Reference-aware annotations, biological network/structure integrations with source provenance |
| Nisarg | Backend modules evidence, drugs, cohorts, literature, trials | Source-specific clinical evidence, drug/cohort/trial references and dataset versions |

Pallav owns API route registration and cross-module integration. Owners may implement internals in their modules but should agree routes and schema changes before registering public endpoints. Param's backend adapters will 
live under clients/integrations when authorized; no inferred algorithms belong in Node foundation code.

## Shared contract process

1. Propose a contract change with affected producers/consumers, units, nullability, version and migration notes.
2. Review with Pallav and affected owners. JSON Schema is canonical; do not fork definitions in Pydantic/Zod.
3. Update valid/invalid synthetic fixtures, semantic checks in both languages and endpoint docs together.
4. Run contract validation, lint and tests. Consumers must pin the contract directory/version used for a run.
5. Required fields, enum changes and changed semantics are breaking; introduce `contracts/v2`, keep v1 available, and coordinate migration. Never silently reinterpret genome assemblies or evidence levels.

No other team member's implementation has been added by Phase 0. Directory placeholders reserve ownership only.
