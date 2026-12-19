# MED-03 evaluation — 18 December 2026

This milestone is **not fully complete**. No predictive lift or clinical performance claim is made. Synthetic fixtures and infrastructure smoke tests are distinguished from scientific performance evaluation.

## Signature recovery

Reused Anuj's official SHA256-verified COSMIC v3.6 GRCh38 matrix and NNLS implementation. Reproducible command from repository root with the tested Python environment:

```bash
PYTHONPATH="$PWD:$PWD/ml" ml/.venv/bin/python -m ml.signatures.cli benchmark \
  --seed 42 --genome-build GRCh38 --output /tmp/signature-evaluation.json
```

Executed 180 multinomial **spectrum-level** mixtures (100/1000/10000 mutations, 1/3/5 source signatures, 20 repetitions per group). Seed 42; generator pool SBS1, SBS2, SBS3, SBS4, SBS5, SBS7a, SBS13, SBS18; full catalogue fitting; source weights available in the generated output.

| Measure | Observed |
|---|---:|
| Mean ground-truth vs estimated exposure cosine | 0.861629 |
| Median exposure cosine | 0.978243 |
| Minimum exposure cosine | 0.000000 |
| Fraction with exposure cosine >=0.90 | 71.6667% |
| Mean reconstruction-spectrum cosine | 0.980618 |
| Exact active-signature set recovery | 30.0% |

### Forward selection evaluation

The optional forward method fits the full 101-column catalogue. It adds one signature at a time using multinomial likelihood, refits proportions by expectation maximization and stops when the gain fails a complexity penalty. The generator pool and source count are hidden from the fitter. All low-count cases remain included.

| Mean cosine | NNLS | Forward |
|---|---:|---:|
| Original 180 mixtures, seed 42 | 0.861629 | 0.912389 |
| 540 additional mixtures, seeds 731, 2026 and 9901 | 0.866732 | 0.917877 |
| PCAWG published exposure agreement, 2,780 matched specimens | 0.340720 | 0.445562 |
| PCAWG spectrum reconstruction | 0.992271 | 0.985260 |

The additional seeds use the same eight-signature generator. Forward reached 0.90 in 83.52% of those cases. Seed 9901 averaged 0.899268. The original 100-mutation five-source stratum averaged only 0.489. The real comparison uses exact specimen and histology matches with equal mutation totals, historical published activity labels and COSMIC v3.6 GRCh37. Catalogue differences and model disagreement can both affect agreement. Published assignments are estimates. Real exposure agreement remains below target. Full human FASTA extraction and indel decomposition remain unverified.

Run from the repository root with the ML interpreter. Use python -m ml.signatures.recovery_audit for [aggregate results](docs/SIGNATURE_RECOVERY.json) after downloading both pinned COSMIC matrices. The audit retrieves pinned open PCAWG spectra and activities. Use --select with the benchmark or analyze CLI, or set SBS_FIT_METHOD=forward in the signature service. NNLS remains the default given the real-data gap and reconstruction tradeoff.

[Clonal public evaluation](docs/CLONAL_PUBLIC_DATA_VALIDATION.json) compares 804 primary AML VAFs to multisample cluster labels and checks 432 paired assay groups. For 351 groups, a single population with a fitted relative growth rate over one normalized interval predicts a held-out replicate. Mean absolute ratio error was 0.087073. The endpoint calculation is equivalent to carrying the training geometric mean forward. It cannot validate time dynamics, ancestry, patient-specific resistance or clinical outcomes.

## Predictive baseline and explainability

**Blocked / not evaluated.** No approved labelled TCGA/DepMap-equivalent benchmark cohort, fixed clinical task, trained model or compatible feature artefact exists locally. No AUROC, C-index, improvement, SHAP result or ablation score is fabricated.

`ml/scripts/prepare_benchmark.py` and `ml/scripts/evaluate_prediction.py` provide the reproducible reviewed-data path. The predefined ten-oncogene presence baseline is KRAS, NRAS, HRAS, BRAF, EGFR, ERBB2, PIK3CA, KIT, MET, ALK. This is an operational benchmark definition, not a universal biological ranking. Logistic baseline and proposed signature/pathway model use the same held-out cohort, train-only imputation/scaling and AUROC metric. Patient overlap across splits is rejected; patient bootstrap confidence intervals and signature-only/pathway-only ablations are emitted only after actual inputs are supplied. Cohort/task/feature-fit attestations and dataset versions must be reviewed before use. Model serving and feature attribution remain unavailable until this work is validated.

## Clonal reconstruction

Executed the clonal service existing controlled synthetic-case generator and label-invariant evaluation, seed 731 for generation, inference seed 42, six cases. Cases mix high/low CCF populations (0.85/0.17), purity 0.65–0.95, copy number 2/3, explicit multiplicity 1 and binomial read counts at depth 900–1599.

- Mean adjusted Rand index: **0.9340866290**.
- Mean optimally matched assignment accuracy: **0.9629629630**.

These are synthetic mutation assignment measures, not patient validation or ancestry accuracy. The single-bulk model preserves unresolved ancestry, conditional read-count uncertainty and null exclusive fractions. It does not establish a unique biological trunk/branch history. Reproduce with `evaluation.generate_clonal_cases.generate(Path(...),731,6)` and `evaluation.evaluate_clones.run(manifest,42)` under the documented PYTHONPATH.

## Resistance, simulations and evidence

Existing Python tests exercise quantitative paired assays, provenance/context matching, missing-data UNKNOWN behavior, population dynamics, sequential therapy, uncertainty and scenario comparison. The real production worker smoke invoked the actual clonal/resistance/simulation HTTP services. With no matched quantitative assay dataset, clone-drug scores stayed **UNKNOWN/null**. Narrative CIViC evidence was not converted into response scores.

The smoke simulation explicitly supplied hypothetical disjoint initial populations, growth/kill rates and a switching schedule. Its canonical trajectories and research-only flags were validated and stored in an independent child analysis. No treatment winner or patient outcome is inferred. Approved GDSC/PRISM/DepMap quantitative integration is still blocked by missing reviewed data/interface mapping.

Live Ensembl/CIViC/STRING/UniProt/Reactome-backed worker results and source references were validated on synthetic samples containing public BRAF/KRAS alleles. Public TP53 Reactome lookup returned 46 pathways. AlphaFold remains HTTP403 in this environment; restrictions were not bypassed. Google positive sign-in remains unverified without an actual token.

## Automated and process validation

Node: 235 passing tests. Python: 121 passing tests, 2 explicit skips. Canonical Node/Python schema/fixture suites: 28 schemas / 66 expected outcomes. Both linters pass with existing rules; no test suites were disabled. Exact final checks and worker outcomes are recorded in `EVAL_REPORT.md`.


## Newly merged teammate evaluation

The publication merge brought in the standalone frozen METABRIC gene-panel model and owner evaluation at `ml/prediction/EVALUATION.md`, plus explanations/counterfactuals. That report describes a different feature/task pipeline; it does not establish the signature/pathway predictive target above. Its dataset-dependent results were not reproduced during this push. New standalone suites passed59 tests with4 resource-dependent skips, in addition to the existing235 Node/121 Python passes and2 existing skips. Production prediction/explainability registration remains unchanged pending a compatible, reviewed adapter.
