# Phase 1 implementation report

Mutation file ingestion, validation and normalization are implemented as a stateless service and two Express endpoints. No persistence, authentication, analysis algorithms, external biological API calls, frontend changes or Phase 2 features were added. No code was pushed in this phase.

## Files and dependencies

Created under `backend/src/modules/ingestion`:

- `ingestion.routes.js`, `ingestion.controller.js`, `ingestion.service.js`, `ingestion.constants.js`, `ingestion.errors.js`.
- `upload/upload.middleware.js`, `upload/fileValidator.js` for private disk uploads, content checks, hashing, bounded gzip and cleanup.
- `parsers/maf.parser.js`, `vcf.parser.js`, `copyNumber.parser.js`.
- `normalization/primitives.js`, `vaf.calculator.js`, `mutation.normalizer.js`.
- `quality/qualityReport.js`, `moduleReadiness.js`.

Created `backend/tests/ingestion.test.js`, synthetic input fixtures in `backend/tests/fixtures/ingestion`, and `backend/scripts/benchmark-ingestion.js`. Added `docs/INGESTION.md` and this report.

Modified backend package/lockfile, app route registration, centralized error handler, environment validator/example, Vitest configuration, root README and backend README. Existing `.env` and teammate implementations were preserved. Shared v1 schemas and fixtures were not changed.

Dependencies added: Multer (multipart), @gmod/vcf (established VCF parser), csv-parse (quoted CSV/TSV parser). No Python ingestion runtime added. The parser decision and source links are in INGESTION.md; pysam/htslib was evaluated for future indexed/reference workflows but avoided as an additional process/runtime dependency for this bounded phase.

## Architecture and formats

File handling → content detection → format-specific parsing → sample/build resolution → allele/VAF normalization → shared contract checks → deduplication → optional interval-based CN mapping → contract-valid profile and quality/readiness/provenance sidecars. Controller only handles multipart options and envelopes. Reusable exports support CLI/batch/test consumers without MongoDB or ML services.

MAF and VCF 4.x are supported, including gzip VCF; CN CSV/TSV is supplementary only. All input fixtures are synthetic development data. Unsupported symbolic alleles/breakends/MAF unanchored indels have explicit diagnostics; invalid individual variants can be rejected while retaining usable records. The existing v1 schema does not support structural variants. No licensed public examples or judge data were used; synthetic coverage was sufficient for this phase, but broader real-world conformance remains unverified.

## Samples, coordinates and measurements

Single-sample inference only; multi-sample files require explicit selection. FORMAT sample counts remain isolated and INFO population AF is never used as tumour VAF. Multiallelic rows expand with correct AD Number=R and AF Number=A indices. DP Number=1 cardinality is checked. Mutation IDs hash sample plus canonical variant identity. Counts and fractions remain null when unknown; legitimate zeros are retained. Calculated fractions take precedence and material reported conflicts are diagnosed. Duplicate measurements are not averaged; first values are retained, all source links preserved.

Coordinates are 1-based closed with assembly aliases mapped explicitly and conflicts rejected. No implicit liftover or guessed bases. Alleles are uppercased and parsimoniously trimmed. Anchored VCF indels remain explicitly unresolved for reference-aware left alignment; unanchored MAF indels are rejected. Full REF correctness cannot be asserted without a matching FASTA. CN segments use absolute copy units, reject overlaps and mismatched samples/builds, and map via per-chromosome binary search with whole-variant containment.

## API

- `POST /api/v1/ingestion/inspect`: multipart file → format, columns, sample IDs, build declarations, row counts and structural diagnostics.
- `POST /api/v1/ingestion/normalize`: multipart file, optional copyNumber, options JSON → profile, quality, readiness, provenance, missing optional columns and warnings.

Existing success/error envelopes and request IDs are preserved. Invalid options/multipart return safe errors; temporary files are removed on success and ordinary failure. No uploaded contents are logged. Default limits are 32 MiB/file, 128 MiB decompressed, 100,000 source rows and expanded alleles, 64 MiB output, 64 KiB text lines and 25 diagnostic examples. Responses are never silently truncated. Full usage and curl commands are in INGESTION.md.

## Tests and validation

- Baseline Phase 0: 82 tests passed; 28 schemas/66 fixtures passed in Node and Python.
- A pre-existing teammate node:test file caused Vitest's discovery to fail. The test command now runs it with its original Node runner, excluded from Vitest; teammate tests were not edited.
- Final `npm test`: **114 Vitest tests (82 existing + 32 ingestion) and 8 Node tests passed**.
- `npm run lint`: passed.
- `npm run validate:contracts`: 28 schemas and 66 fixtures passed.
- `python3 contracts/python/validate.py`: same schema/fixture suite passed.
- An actual synthetic VCF ingestion output with supplementary CN was independently validated by the Python MutationProfile helper.
- API integration tests cover inspect/normalize envelopes, failures, upload limits and temporary cleanup without MongoDB. Other tests cover MAF variants, gz parity, sample isolation, allelic counts/cardinality, missing measurements, assemblies, duplicates, CN, unsupported alleles, decompression/record/output limits and readiness.
- `git diff --check`: passed. Existing .env is ignored and unchanged.

## Measured benchmark

Executed `npm run benchmark:ingestion` on Node 22.23.2 using generated single-sample VCFs with unique SBS records and no depths. The benchmark is reproducible and validates each output through MutationProfile, checking exact retained count. These are service benchmarks, not concurrent HTTP throughput measurements.

| Source records | Input bytes | Time (ms) | Peak RSS (MiB) | Retained | Rejected |
|---:|---:|---:|---:|---:|---:|
| 1,000 | 27,989 | 27 | 118 | 1,000 | 0 |
| 10,000 | 288,990 | 119 | 178 | 10,000 | 0 |
| 100,000 | 2,988,991 | 911 | 555 | 100,000 | 0 |

Peak RSS comes from process.resourceUsage and is cumulative across sequential workloads in the same process. It includes input generation, validation, output serialization and prior workloads. No claim of isolated per-file peak or concurrent capacity is made. Benchmark uses a trusted programmatic **256 MiB output limit**, while the default API limit remains **64 MiB**. Large provenance-rich outputs may therefore be rejected by the API and need splitting. Processing is bounded-memory, not an end-to-end streaming pipeline. No performance claims are made for other variant mixtures or files not tested.

## Contracts and limitations

No existing contract changed. Rich quality, provenance and readiness are documented response sidecars; canonical MutationProfile remains unchanged. The v1 left-alignment wording is stronger than what can be established without a matching local reference. The emitted warnings and per-source normalization states are mandatory context for consumers; structurally valid profiles must not be described as fully reference-normalized. A future separately versioned normalization-status sidecar schema is proposed for team review rather than silently adding fields to closed v1 contracts.

Other limitations: no FASTA anchoring/left alignment, no structural-variant normalization, no site-only VCF sample assignment, no arbitrary reference-path inference, no full somatic classification or GT filtering, no copy-number overlap arbitration, no external annotation/network availability lookup, no calibrated readiness thresholds, no worker/concurrency admission control, no crash-recovery temp janitor, and no actual biological execution. Temporary cleanup is guaranteed in ordinary request success/failure paths; abrupt OS/process termination is outside that guarantee. Large responses are bounded/rejected, not persisted for paging. Real-world format diversity and reference-aware validation remain future work.

## Team handoff

Use the curl/JSON extraction commands in INGESTION.md to create profile.json, then validate with the unchanged Node/Python v1 helper. Always keep the associated quality/provenance/readiness/warnings.

- Anuj: consume normalized SBS/indel coordinates and available gene fields. Signature fitting remains blocked without reference context and validated fitting prerequisites; pathways need network resources.
- Param: check actual VAF/count/CN/purity coverage. No inferred clones, resistance scores or simulation outputs have been fabricated.
- Vedansh: use declared assembly and coordinates plus source links for enrichment; resolve reference normalization before claiming canonical indel identity.
- Nisarg: inspect cancer type and molecular/protein annotation coverage before evidence mapping. No clinical assertions are generated.

Pallav can reuse inspectMutationFile, normalizeMutationFile, parseCopyNumberFile, buildMutationProfile, generateQualityReport and evaluateModuleReadiness for future orchestration after approval. Stop here: database persistence and Phase 2 remain unimplemented.

## Integration before push

Merged the latest teammate annotation, reference-network and ML work without content conflicts. The biological contract suite was converted upstream from node:test to Vitest, so the Phase 1 runner exclusion and extra Node invocation were removed. No teammate tests were edited; all suites now use Vitest. The earlier test counts above describe Phase 1 before this merge.
