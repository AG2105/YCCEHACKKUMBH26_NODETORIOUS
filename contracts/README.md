# Shared oncology contracts v1

`v1/*.schema.json` are canonical JSON Schema Draft 2020-12 exchange contracts. All structured payloads carry `schemaVersion: "1.0.0"`; scalar status/error schemas are v1 enumerations. Schema `$id` values are stable relative filenames resolved from this directory, independent of deployment hosts. `sbs96-channels.json` is ordering metadata, not a schema.

All listed fields are required unless absent from `required`. Unknown values use explicit null only where permitted, distinct from zero or an empty measured result. Arrays of records must not imply availability by themselves: use ModuleResult status. Additional top-level fields are rejected, except explicitly extensible metadata/scenario objects; do not put direct patient identifiers there.

## JavaScript

From `backend/`, run `npm run validate:contracts`. Programmatic use:

```js
import { validateContract } from './src/contracts/validator.js';
const { valid, errors } = validateContract('MutationProfile', payload);
```

The helper compiles every schema with Ajv and formats, then checks cross-field and graph invariants recursively. Do not log error payloads from patient data. `errors` are development diagnostics, not public API responses.

## Python

Install `jsonschema` and `referencing` in the independent Python service environment. Load the same files, not handwritten copies:

```python
import json
from pathlib import Path
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

root = Path('contracts/v1')  # repository root working directory
schemas = [json.loads(p.read_text()) for p in root.glob('*.schema.json')]
registry = Registry().with_resources((s['$id'], Resource.from_contents(s)) for s in schemas)
by_name = {s['title']: s for s in schemas}
validator = Draft202012Validator(by_name['MutationProfile'], registry=registry,
                               format_checker=FormatChecker())
validator.validate(payload)
```

JSON Schema validates structure and formats. Standard JSON Schema cannot express arbitrary graph references or arithmetic across fields. The reference helper `python/validate.py` validates both schemas and the semantic rules below. Run `python3 contracts/python/validate.py` from the repository root to check all shared fixtures. Import `validate_contract(name, payload)` from this helper for full validation; an empty error list means valid. Dependencies are included in `../ml/requirements.txt`. Consumers must also apply the semantic rules below; do not claim full cross-field validation from jsonschema alone. The Node adapter and Python reference helper run the same fixture manifest. Python producers must preserve parity when modifying semantic rules. No Python web service, inference implementation or duplicate structural schema is introduced by Phase 0.

## Semantic rules (normative)

- Mutations: 1-based closed reference interval; end = position + len(referenceAllele) - 1. Alleles differ. SBS has two single bases; MNV equal multi-base lengths. INS/DEL use a shared first-base anchor with the shorter allele length one. Reference left alignment requires the matching reference FASTA and is a producer responsibility, not checked by schemas. No assembly conversion. One record per alternate allele, with sourceRecordId preserving input record/allele linkage. Counts cannot individually exceed known read depth.
- Copy-number intervals cannot reverse; major >= minor; known minor + major equals total (tolerance 1e-6). Units are absolute copies per tumour cell.
- Profiles: unique sample and mutation IDs; sample case IDs match the profile; all mutation/segment sample IDs exist and assemblies match the sample. Source file metadata plus sourceRecordId permit tracing; producers define the sourceRecordId link convention (fixture uses file:record:allele).
- Graphs: unique node/edge IDs, namespaced node IDs; every edge endpoint exists. Edge supporting evidence IDs may refer to external evidence records and need not be graph nodes.
- Clone parent references exist and are acyclic; alternative trees obey the same constraints and each child has at most one parent. Exclusive fractions sum to <=1 (1e-6 tolerance). Cellular prevalence overlaps and must never be constrained to sum to one.
- Unsupported/unknown resistance rows have null scores and no fabricated supporting evidence. Supported rows have a score whose metric is explicit; a model estimate need not have clinical evidence.
- Simulation time points strictly increase; therapy intervals cannot reverse; all trajectory and burden lengths match the time axis. Units are explicit. Outputs are research-only.
- Cohort comparisons use recorded gene symbols only, exclude held-out reference patients, and report denominators with descriptive prevalence intervals. Similarity or prevalence is not a cancer diagnosis, mutation callability result, or clinical prediction.
- Nonempty classification probability vectors have unique classes and sum to one (1e-6 tolerance).
- Completed modules contain no errors; failed modules have errors; all terminal module statuses have completedAt. Non-completed module data is null. Module data matches its declared module type.
- Analysis modules must match their slot and analysis ID. COMPLETED requires all slots completed; PARTIALLY_COMPLETED requires at least one completed and one failed/skipped/cancelled slot. Terminal analyses have completedAt. Null means unavailable; never fabricate successful modules.

## Fixtures and compatibility

`fixtures/manifest.json` lists schema, filename, expected validity and synthetic marker for every fixture. All fixtures are synthetic development data. Scalar enum fixtures cannot carry metadata, so their synthetic marker lives in the manifest. Every schema has a valid and an invalid example; specialized failures test biological and graph semantics. Fixtures never power production endpoints.

Minor compatible extensions require consumer review because closed objects intentionally reject unknown fields. Required/nullable/enum/units/coordinate changes require a new major directory. Never rewrite v1 meaning in place after adoption. Follow the review process in `docs/MODULE_OWNERSHIP.md` and record software, dataset and model versions in provenance. JSON Schema validation does not establish biological correctness or clinical validity.
