# REST contract v1

GET /health and GET /api/v1/health return HTTP 200 with status and version. GET /api/v1/status returns engines (end-to-end readiness), references (recognized nonempty files by category), checkpoints (candidate paths relative to checkpoints) and genome_build. Presence does not certify a release, integrity or usability.

POST paths below use /api/v1. Empty bodies and valid JSON requests return HTTP 501 with a detail string until each stage is connected. Malformed input returns 422. Missing resources in implemented operations map to 503. Unexpected failures return 500. Never display an error as a result. See /openapi.json for current validation schemas.

| Path | Input | Planned output |
|---|---|---|
| /analyze | MutationBatch | Analysis |
| /signatures/analyze | MutationBatch | SignatureResult |
| /pathways/analyze | MutationBatch | PathwayResult |
| /predictions/subtype | Features | Prediction |
| /clones/reconstruct | MutationBatch | CloneTree |
| /simulation/resistance | Scenario | Simulation |
| /evidence/search | Query | Evidence |

MutationBatch contains a nonempty mutations array for one sample and build. Each record requires sample_id, chromosome, position, end_position, reference_allele, alternate_allele and genome_build (GRCh37 or GRCh38). Coordinates are 1-based inclusive. Normalize indels using anchored alleles and split alternate alleles before submission. Gene, classification, type, VAF, depth, alternate count, copy numbers, multiplicity and purity are optional and unknown when null. VAF is in [0,1] and purity in (0,1]. No measurement is imputed.

Synthetic request example

```json
{"mutations":[{"sample_id":"synthetic","chromosome":"1","position":7,"end_position":7,"reference_allele":"A","alternate_allele":"T","genome_build":"GRCh38"}]}
```

File uploads are pending. ML_MAX_UPLOAD_MB reserves a limit for that future handler. Keep the service on a trusted network and enforce authentication and body limits at the gateway before handling real data.
