# Param validation record

This records observed local Python 3.11.15 results before committing Param's research service. Canonical contracts and the existing Node.js stack are retained. The service is app.clonal_main:app on port 8002.

## Automated validation

Python 3.11.15 collected 98 ML tests. Observed result was 97 passed and one skipped. The remaining skip belongs to signature recovery in the other service scope. Ruff, dependency checks and compilation passed. Canonical validation passed 28 schemas and 66 shared synthetic fixtures.

## Scientific checks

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

Read-count assignment stability conditions on fixed mixture centers, purity, copy number and multiplicity. It is not ancestry confidence. Topology enumeration conditions on exact CCF estimates and the infinite-sites model. Subclonal copy-number inference and multi-region phylogenetics are outside this implementation.

Assay-derived rates require caller-supplied quantitative observations and matching source records. No actual response cohort, verified assay dataset or clinical calibration is bundled. Missing data remain unavailable or unknown. Simulations do not prescribe treatment or estimate response from genotype. Parameter sensitivity uses explicit hypothetical ranges.

MAF/VCF normalization, signature fitting and pathway/prediction implementations remain in the other team's service scope.
