# Module responsibilities

| Component | Scope | Outputs |
|---|---|---|
| Backend orchestration | Configuration, auth, ingestion, persistence, jobs and reports | API routes, stored profiles and analysis artifacts |
| Signature and pathway service | Mutation catalogs, signature fitting, network analysis and prediction | Versioned scientific result payloads |
| Clonal service | Clonality, resistance and treatment simulation | Conditional clone trees, measured assay response and research trajectories |
| Annotation integrations | Genomic, pathway and protein providers | Source-aware annotations, networks and reference tracks |
| Evidence integrations | Clinical evidence, drugs, cohorts, literature and trials | Source-specific evidence levels and versioned data |

The backend owns public route registration and orchestration. Python services own scientific computation. Canonical contracts define the interface between producers and consumers.

## Shared contract process

1. Propose a contract change with affected producers/consumers, units, nullability, version and migration notes.
2. Review with the backend and affected module maintainers. JSON Schema is canonical; do not fork definitions in Pydantic/Zod.
3. Update valid/invalid synthetic fixtures, semantic checks in both languages and endpoint docs together.
4. Run contract validation, lint and tests. Consumers must pin the contract directory/version used for a run.
5. Required fields, enum changes and changed semantics are breaking; introduce `contracts/v2`, keep v1 available, and coordinate migration. Never silently reinterpret genome assemblies or evidence levels.
