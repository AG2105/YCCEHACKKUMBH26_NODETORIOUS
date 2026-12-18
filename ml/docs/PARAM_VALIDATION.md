# Param validation record

This records observed local validation for Param's research service. Canonical contracts and the existing Node.js stack are retained. The service is app.clonal_main:app on port 8002.

## Automated validation

The ML suite passed 126 tests with `tests/test_prediction_scientific_api.py` excluded because its `httpx2` test dependency is unavailable. The focused changed clonal tests passed 22 tests. Ruff passed for the changed Python files; the repository-wide Ruff run reports 32 diagnostics elsewhere. Backend clonal/ingestion/persistence tests passed 61 tests, targeted ESLint passed for changed JavaScript files, and canonical validation passed 29 schemas and 68 shared synthetic fixtures. The repository-wide backend lint still reports three existing errors in assistant modules.

## Scientific checks

- Joint synthetic two-sample inference recovers crossing prevalence patterns, retains ambiguity, and rejects incomplete locus-by-sample observations rather than treating missing calls as absence.
- A commit-pinned AML primary/relapse VAF comparison selected five groups versus five published SciClone groups across 804 eligible mutations (adjusted Rand agreement 0.9960470445820153). This does not validate patient CCF accuracy or biological ancestry.
- A linkage audit of the public Zenodo AML WES/scDNA-seq dataset (record 17742256) matched 26 of 30 timepoint-level filtered-WES mutation records to the same gene and protein substitution in the single-cell variant catalogs (14 distinct patient-mutation pairs across eight bulk samples). This establishes partial assay overlap only; it is not an inference-accuracy metric.
- Read-count CCF intervals narrow with increasing depth and retain values exceeding one.
- Synthetic low-VAF clustering is tested independently of truth labels.
- Feasible phylogenies obey parent prevalence, sibling sum and virtual root constraints. Equal prevalences remain unresolved.
- Paired assays require source, molecular, disease and therapy matching. Unsupported and unknown rows have null scores.
- Exponential, logistic and transition trajectories match analytic solutions.
- Transition flows conserve total population in the absence of growth and killing.
- Equal exposure durations produce equal final burden under independent exponential growth.
- Monte Carlo parameter sensitivity is deterministic under a fixed seed.
- Fishplot fractions sum to one and preserve separate total-burden trajectories.

## Observed synthetic evaluation

Generated six cases with seed 731 using evaluation.generate_clonal_cases. Each case contains 24 high-CCF and 12 low-CCF mutations with varying purity, tumour copy number and binomial read sampling. Evaluation seed was 42. Truth labels were supplied only to the evaluator.

| Metric | Observed |
|---|---|
| Cases | 6 |
| Mean adjusted Rand index | 0.9340866290018832 |
| Mean permutation-matched assignment accuracy | 0.9629629629629629 |
| Evaluation wall seconds | 10.036726800026372 |
| Peak traced Python allocation bytes | 3184738 |

These are a small synthetic smoke evaluation, not clinical-cohort performance. Traced allocations exclude native library memory. Some cases are overclustered, so the result is not perfect. Model selection uses BIC and remains sensitive to measurement variation.

Run the evaluation from ml, choosing a new output directory.

```powershell
.\.venv\Scripts\python.exe -m evaluation.generate_clonal_cases tmp\new_param_cases --seed 731 --cases 6
.\.venv\Scripts\python.exe run_eval.py clones tmp\new_param_cases\manifest.json
```

## Remaining scientific boundaries

Read-count assignment stability and joint topology support condition on the model assumptions; neither is calibrated ancestry confidence. Copy-number-state fractions are assumed independent of mutation carrier status. The AML SciClone comparison validates only clustering agreement with published model-derived labels. The Zenodo dataset includes single-cell genotypes and clone annotations, but the distributed files do not include per-sample WES purity estimates, and only a subset of bulk mutation records can be linked unambiguously to single-cell variants. It therefore does not establish absolute patient CCF accuracy or calibrated biological ancestry confidence. These claims remain conditional until matched purity, copy-number, multiplicity and independent lineage truth are evaluated.

Assay-derived rates require caller-supplied quantitative observations and matching source records. No actual response cohort, verified assay dataset or clinical calibration is bundled. Missing data remain unavailable or unknown. Simulations do not prescribe treatment or estimate response from genotype. Parameter sensitivity uses explicit hypothetical ranges.

MAF/VCF normalization, signature fitting and pathway/prediction implementations remain in the other team's service scope.
