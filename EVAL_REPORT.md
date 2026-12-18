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

High reconstructed-spectrum similarity does not establish accurate exposure recovery. The >=0.90 recovery target is **not achieved across these mixtures**, including a mean below 0.90. No fitting algorithm was altered to hide this. Full synthetic MAF/VCF-to-context recovery against a matching human FASTA was not evaluated because that resource is absent. Tiny utility-test genomes are never used to infer actual tumour signatures. Indel decomposition is not implemented. One old withheld-mixture placeholder test and the pinned PCAWG-data test remain explicitly skipped; neither is counted as a pass.

## Predictive baseline and explainability

**Blocked / not evaluated.** No approved labelled TCGA/DepMap-equivalent benchmark cohort, fixed clinical task, trained model or compatible feature artefact exists locally. No AUROC, C-index, improvement, SHAP result or ablation score is fabricated.

`ml/scripts/prepare_benchmark.py` and `ml/scripts/evaluate_prediction.py` provide the reproducible reviewed-data path. The predefined ten-oncogene presence baseline is KRAS, NRAS, HRAS, BRAF, EGFR, ERBB2, PIK3CA, KIT, MET, ALK. This is an operational benchmark definition, not a universal biological ranking. Logistic baseline and proposed signature/pathway model use the same held-out cohort, train-only imputation/scaling and AUROC metric. Patient overlap across splits is rejected; patient bootstrap confidence intervals and signature-only/pathway-only ablations are emitted only after actual inputs are supplied. Cohort/task/feature-fit attestations and dataset versions must be reviewed before use. Model serving and feature attribution remain unavailable until this work is validated.

## Clonal reconstruction

Executed Param's existing controlled synthetic-case generator and label-invariant evaluation, seed 731 for generation, inference seed 42, six cases. Cases mix high/low CCF populations (0.85/0.17), purity 0.65–0.95, copy number 2/3, explicit multiplicity 1 and binomial read counts at depth 900–1599.

- Mean adjusted Rand index: **0.9340866290**.
- Mean optimally matched assignment accuracy: **0.9629629630**.

These are synthetic mutation assignment measures, not patient validation or ancestry accuracy. The single-bulk model preserves unresolved ancestry, conditional read-count uncertainty and null exclusive fractions. It does not establish a unique biological trunk/branch history. Reproduce with `evaluation.generate_clonal_cases.generate(Path(...),731,6)` and `evaluation.evaluate_clones.run(manifest,42)` under the documented PYTHONPATH.

## Resistance, simulations and evidence

Existing Python tests exercise quantitative paired assays, provenance/context matching, missing-data UNKNOWN behavior, population dynamics, sequential therapy, uncertainty and scenario comparison. The real production worker smoke invoked the actual clonal/resistance/simulation HTTP services. With no matched quantitative assay dataset, clone-drug scores stayed **UNKNOWN/null**. Narrative CIViC evidence was not converted into response scores.

The smoke simulation explicitly supplied hypothetical disjoint initial populations, growth/kill rates and a switching schedule. Its canonical trajectories and research-only flags were validated and stored in an independent child analysis. No treatment winner or patient outcome is inferred. Approved GDSC/PRISM/DepMap quantitative integration is still blocked by missing reviewed data/interface mapping.

Live Ensembl/CIViC/STRING/UniProt/Reactome-backed worker results and source references were validated on synthetic samples containing public BRAF/KRAS alleles. Public TP53 Reactome lookup returned 46 pathways. AlphaFold remains HTTP403 in this environment; restrictions were not bypassed. Google positive sign-in remains unverified without an actual token.

## Automated and process validation

Node: 235 passing tests. Python: 121 passing tests, 2 explicit skips. Canonical Node/Python schema/fixture suites: 28 schemas / 66 expected outcomes. Both linters pass with existing rules; no test suites were disabled. Exact final checks and worker outcomes are recorded in `docs/PHASE_6_7_REPORT.md`.


## Newly merged teammate evaluation

The publication merge brought in the standalone frozen METABRIC gene-panel model and owner evaluation at `ml/prediction/EVALUATION.md`, plus explanations/counterfactuals. That report describes a different feature/task pipeline; it does not establish the signature/pathway predictive target above. Its dataset-dependent results were not reproduced during this push. New standalone suites passed59 tests with4 resource-dependent skips, in addition to the existing235 Node/121 Python passes and2 existing skips. Production prediction/explainability registration remains unchanged pending a compatible, reviewed adapter.
