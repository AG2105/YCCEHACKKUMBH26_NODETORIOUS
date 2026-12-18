# Phase 4 • METABRIC explanations and bounded research counterfactuals

**Research scope.** These reports describe how a fixed classifier calculates a score. Flipping a binary input is an arithmetic operation. It gives no evidence that a corresponding tumour state exists, can be achieved, or would change any biological or clinical outcome. Do not use these outputs for diagnosis, prognosis, resistance, treatment selection or estimates of drug response.

## Frozen model and accounting

The [panel artifact](panel-0.1.0.json) remains at version 0.1.0 with SHA-256 3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d. No fit, split, calibration or threshold changed. The [Step 2 limitations](INFERENCE_VALIDATION.md) still apply. The target is the recorded METABRIC Basal label versus the other five named classes.

For each of 168 exact gene symbols, x is 1 for at least one qualifying reported mutation and 0 for none on a confirmed assay. The artifact specifies the variant classes. Unknown status is never coerced to 0. The logit equals the intercept plus the sum of coefficient × x. The probability is the sigmoid of that logit. Basal requires p ≥ 148/1497 (0.09886439545758183). The constant is the original training prevalence, not a clinical cutoff.

The existing Python entry point `ml.prediction.inference.explain(record)` retains the active terms and adds all 168 indicators, coefficients and contributions under genes. Each explanation reconstructs the logit using math.fsum and verifies both the logit and sigmoid against the original scoring path. Positive and negative arrays rank nonzero terms by descending magnitude with lexical gene ties. Absent features have zero contribution even when their coefficients are large. The all-zero reference is a model input, not a healthy individual.

The Phase 2 loader checks Reactome 92 and HGNC 2026-12-01 against pinned hashes. Each human pathway uses a set intersection with the nonzero observed contributors. Each gene counts once within that pathway. The same gene may appear in multiple pathways, so the signed sums cannot be added across pathways. Pathway membership does not establish statistical enrichment or functional disruption. The report includes sources and unmapped contributors. A missing reference manifest produces a warning and null annotations. Checksum failure stops the run. No Phase 1 WGS exposures are inferred from this targeted assay.

## Search and safeguards

Use `ml.prediction.counterfactual.counterfactual(record, max_edits=3, candidates=None, immutable=())`. The goal is the opposite class. Budgets are integers from 0 to 168. Omitted candidates allow all supported genes. An explicit empty list allows none. Immutable genes override candidates. Input objects are not changed.

Changing x to 1−x moves the logit by coefficient × (1−2x). For each increasing edit count, enumerate feasible counts of additions and removals. Within each count pair, sort these signed gains in the target direction and take the best prefix of each group. Additivity makes this optimal for that count pair. Including unfavorable removals allows room under the burden cap. Return the smallest crossing count, then prefer the largest margin in the target direction and lexical ties. Rescore the result through the frozen classifier. This argument applies only to the stated binary additive model and constraints.

* **crossed** includes both full input maps, probabilities, logits and classes, signed logit difference, edits and limits.
* **no_solution** means no permitted crossing exists within this budget. The hypothetical state and delta are null. The original score and limits are retained.
* **unsupported** blocks search on unknown or incompatible context, a training-unseen positive (HRAS), or a burden above the training maximum of 48. The original score carries warnings. Candidate flips cannot introduce unsupported positives or exceed that maximum. These guards cannot establish joint biological plausibility.
* Missing or invalid features fail before search. A complete all-zero record carries a callability warning. Use explicit tissue breast, sampleType Primary, assembly GRCh37 and panel METABRIC_173. See [input rules](INFERENCE_VALIDATION.md).

## Worked CLI check

For the illustrative arithmetic fixture below, TP53 and PIK3CA were the only indicators set to 1. This is not a patient or an evaluation sample.

| Quantity | Observed output |
|---|---:|
| Intercept | −3.9084114915 |
| TP53 term | +2.8031670293 |
| PIK3CA term | −1.0435213695 |
| Reconstructed logit | −2.1487658317 |
| Basal probability | 0.1044466078 |
| Model class | Basal |
| Distinct matching Reactome IDs | 244 |

For example, R-HSA-9006934 included only PIK3CA among these two genes, giving −1.0435213695 log odds. Allowing either indicator to change returned a one-edit crossing. The hypothetical input had TP53 = 0 and PIK3CA = 1, probability 0.0070201007, class Other and logit change −2.8031670293. Restricting edits to PIK3CA alone returned no_solution. These outputs are mechanical sensitivity checks.

## Reproduce from repository root

Use Python 3.11 and the [baseline environment](README.md). Choose unused filenames. Keep real inputs and outputs private. The example creates an explicit artificial vector for a software check only.

```powershell
python -m pip install -r requirements-ml.txt -r contracts/python/requirements.txt numpy==2.3.5 scipy==1.17.1 scikit-learn==1.8.0 ruff==0.17.8
python -B -m ml.pathways.cli download
python -B -c "import json; from ml.prediction.inference import DOMAIN,template; r=template(); r.update(DOMAIN,analysisId='arithmetic-test'); r['features']={g:int(g in ('TP53','PIK3CA')) for g in r['features']}; json.dump(r,open('example.json','x'))"
python -B -m ml.prediction.cli explain --input example.json --output detail.json --contract-output module.json
python -B -m ml.prediction.cli counterfactual --input example.json --max-edits 2 --candidates TP53 PIK3CA --output search.json --contract-output counterfactual-v1.json
python -B -m ml.prediction.cli counterfactual --input example.json --max-edits 1 --candidates PIK3CA --output none.json
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests
python -m ruff check --no-cache ml/pathways ml/prediction
python -m ruff format --check --no-cache ml/pathways ml/prediction
python -m ruff check --no-cache ml/signatures --statistics
python -m ruff format --check --no-cache ml/signatures
```

For the full data-dependent regression suite, retain the Phase 1 [reference and PCAWG downloads](../signatures/REAL_DATA_VALIDATION.md), COSMIC GRCh38, Phase 2 references and Phase 3 [METABRIC data and saved split](INFERENCE_VALIDATION.md). Missing resources can cause existing tests to skip. Inference does not require downloading patient records.

## Contracts and validation

The CLI validates the explanation as the explainability branch of ModuleResult v1. The Python helper `explanation_contract.explain_with_contract(record)` returns detail and envelope. Actual execution timestamps and duration vary. The research report is deterministic for fixed bytes, metadata and input. The counterfactual report includes its validated CounterfactualResult v1 projection. Use --contract-output for separate compact exports. The CLI accepts a feature record, not a MutationProfile. A profile alone cannot establish complete assay coverage.

Proposal for Pallav: retain v1 and add versioned research detail fields for artifact and feature versions, intercept and signed units, all indicators, pathway provenance and overlap, original and hypothetical states, threshold, edit bounds, immutable features, signed deltas and explicit search status. Allow null hypothetical state and delta for blocked or unsuccessful searches. An empty v1 candidate list needs the warnings to disambiguate those cases. No shared definitions or routes changed.

**Run results:** 85 tests passed in 39.82 seconds, including 16 Phase 4 cases. Exhaustive checks on six frozen genes covered 64 starting states × four budgets, with no minimum-count discrepancies. Additional checks cover exact threshold equality, ties, capacity, restricted searches, reverse crossings, missing features, deterministic ordering, Reactome overlap, contracts and unchanged prediction arithmetic. Both CLI projections were exercised. Phase 2–4 Ruff checks passed with 23 files formatted. Phase 1 retained 27 lint findings (22 C408, 3 I001, 2 SIM905) and 13 files requiring formatting. The baseline and other owners' files were left untouched.
