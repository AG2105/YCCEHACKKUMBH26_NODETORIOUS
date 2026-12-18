# METABRIC Basal inference • frozen panel 0.1.0

**Use the original probabilities.** Validation-only intercept correction slightly reduced Brier loss, but the paired interval included both improvement and deterioration. The original 168-gene model, prevalence threshold, published evaluation and cohort partitions are unchanged.

## Scope and audit

The [reserved subtype task](../docs/API_CONTRACT.md) and [evaluation template](../../EVAL_REPORT.md) support classification and a ten-oncogene comparison. No original MED-03 problem statement was found in this checkout. The exact Basal endpoint and ten-gene list remain project choices. No explicit mismatch was identified, and competition compliance is unverified.

The binary task is the recorded METABRIC CLAUDIN_SUBTYPE Basal class versus Her2, LumA, LumB, Normal and claudin-low in primary breast tumours. This is a retrospective research score. It has no validated diagnostic, treatment response, resistance or prognostic interpretation.

* Verified all saved patient and sample assignments and split hashes. Cohorts 1–3 supplied 1,497 training patients (148 Basal), cohort 5 supplied 166 validation patients (18 Basal), and cohort 4 supplied 235 test patients (33 Basal). No repeated eligible patients or cross-split patients. Repeated eligible samples would use the first sorted sample ID. Conflicting cohort or subtype fails.
* The panel matrix and case list both require confirmed sequencing. Of 2,509 clinical cases, 76 lacked that confirmation, 529 had missing labels and six were NC. These were excluded. The panel has 168 exact-match indicators after the five historical name exclusions in [the baseline notes](README.md). No label, patient, cohort or clinical predictor enters the feature vector. No scaling or imputation is fitted.
* In training data preparation a zero means no qualifying reported event for that gene on the confirmed assay. Across the eligible cohort 38 patients had no MAF rows and 49 had zero retained features. Per-locus coverage remains unknown. External callers must explicitly supply each status. A missing call is never automatically converted to zero.
* [Model JSON](panel-0.1.0.json) includes the encoding, variant allowlist, feature order, intercept, coefficients, class threshold, training support, revision, source fingerprints and split digests. The canonicalized model SHA-256 is 3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d. Training replay reproduced the saved parameters exactly. Arithmetic scores for all 1,898 records matched the saved coefficient calculation within 1e-14 absolute probability. Test data were used only for partition verification and score equivalence in this step.

## Calibration on validation patients only

The training model stayed fixed. Five stratified folds (shuffle, seed 42) each learned a single intercept offset on the other four validation folds, holding the logit slope at one. This limits flexibility with 18 positives. Out-of-fold scores were pooled. Adoption required a clear reduction in validation Brier loss. No test metrics informed this choice.

| Score | Mean probability | Brier | 95% interval |
|---|---:|---:|---:|
| Original | 13.06% | 0.07467 | 0.05012–0.10243 |
| Cross-fitted offset | 10.99% | 0.07413 | 0.04843–0.10300 |

Observed prevalence was 10.84%. The paired difference (offset minus original) was −0.00054 with 95% interval [−0.00473, 0.00398]. Intervals use 10,000 paired patient bootstrap draws, seed 42, conditional on the computed predictions. They omit training, calibration refit and fold-assignment variability. The small sample and shared calibration folds limit precision. No offset was deployed.

Reliability cells show mean predicted percentage, observed positives / total, and Wilson 95% interval for the observed percentage. Bins include the lower boundary. Membership can change between columns.

| Predicted band | Original | Cross-fitted offset |
|---|---|---|
| 0–5% | 1.49%, 2/98 [0.6–7.1%] | 1.23%, 2/101 [0.5–6.9%] |
| 5–10% | 7.66%, 0/10 [0–27.8%] | 7.03%, 1/11 [1.6–37.7%] |
| 10–20% | 14.85%, 3/19 [5.5–37.6%] | 14.24%, 2/23 [2.4–26.8%] |
| 20–50% | 33.08%, 5/26 [8.5–37.9%] | 34.80%, 9/22 [23.3–61.3%] |
| 50–100% | 61.83%, 8/13 [35.5–82.3%] | 58.83%, 4/9 [18.9–73.3%] |

The original 20–50% group averaged 33.1% predicted versus 19.2% observed. The wide intervals preclude a strong calibration claim. These are group summaries, not individual confidence bounds.

## Offline use

From the repository root, use the [Step 1 environment](README.md). Inference needs the packaged JSON and Python dependencies, without raw METABRIC data. Use fresh output paths.

```powershell
python -B -m ml.prediction.cli template --output record.json
```

Fill analysisId, keep featureSchemaVersion equal to metabric-panel-v1 and fill all 168 features by exact symbol with integer 0 or 1. Use 1 for one or more qualifying reported variants under the artifact's preprocessing rules. Optional context values are tissue = breast, sampleType = Primary, assembly = GRCh37 and panel = METABRIC_173. The template starts with nulls to prevent accidental negative calls.

```powershell
python -B -m ml.prediction.cli predict --input record.json --output prediction.json
python -B -m ml.prediction.cli explain --input record.json --output explanation.json
python -B -m ml.prediction.cli coefficients --output coefficients.json
```

Python callers can import predict(record), explain(record) and inspect_coefficients() from ml.prediction.inference. Invalid records fail without a score. Missing/null calls generate MISSING_FEATURES in CLI error JSON (exit 2) or IncompleteRecord.warnings. Unknown, duplicate JSON keys, booleans, floats and incompatible versions are rejected. Missing context, domain mismatch, all-zero records, positive HRAS (absent in training), and counts exceeding 48 positive genes trigger warnings. These simple support checks cannot detect every shift or verify assay coverage. Treat a mismatched domain score as unsupported.

## Phase 4 interface and contract

Predict returns a validated [PredictionResult v1](../../contracts/v1/PredictionResult.schema.json). Read the Basal entry in classProbabilities. Basal is called when p ≥ 148/1497 (0.09886439545758183), even below 0.5. The threshold was frozen from the training prevalence for research comparison. The sigmoid of intercept plus summed active gene coefficients gives the raw probability. Zero indicators contribute zero and are omitted. Coefficient inspection reports training support. The explain interface exposes intercept, signed terms in log odds, total log odds, probability, threshold and model fingerprint. These are model associations without causal or intervention semantics.

Proposal for Pallav: add structured threshold, positive class, calibration method, contribution units and reference intercept, artifact digest, completeness and domain flags in a versioned extension. Keep incomplete input errors separate from successful predictions. Shared contracts and routes are unchanged.

## Reproduction

Download the pinned references and study as in the README. If the original ignored data/final directory is absent, recreate it with the Step 1 evaluate command using that output path. The freeze command checks the fit and artifact without overwriting them. An optional --output NEW.json writes a separate rebuilt artifact.

```powershell
python -B -m ml.prediction.freeze > calibration-audit.json
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests
python -m ruff check --no-cache ml/pathways ml/prediction
python -m ruff format --check --no-cache ml/pathways ml/prediction
python -m ruff check --no-cache ml/signatures --statistics
python -m ruff format --check --no-cache ml/signatures
```

69 tests passed. Phase 2 and 3 lint and formatting passed. Phase 1 retained 27 existing lint findings (22 C408, 3 I001, 2 SIM905) and 13 files requiring formatting. No Phase 1 files were changed.
