# Clonal validation record

This records observed local validation for the clonal research service. Canonical contracts and the existing Node.js stack are retained. The service is app.clonal_main:app on port 8002.

## Automated validation

The ML suite passed 126 tests with `tests/test_prediction_scientific_api.py` excluded because its `httpx2` test dependency is unavailable. The focused changed clonal tests passed 22 tests. Ruff passed for the changed Python files; the repository-wide Ruff run reports 32 diagnostics elsewhere. Backend clonal/ingestion/persistence tests passed 61 tests, targeted ESLint passed for changed JavaScript files, and canonical validation passed 29 schemas and 68 shared synthetic fixtures. The repository-wide backend lint still reports three existing errors in assistant modules.

## Scientific checks

- Joint synthetic two-sample inference recovers crossing prevalence patterns. Partial observations retain explicit missingness and null support. Clustering is unavailable when no sample supplies counts at every represented locus.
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
.\.venv\Scripts\python.exe -m evaluation.generate_clonal_cases tmp\new_clonal_cases --seed 731 --cases 6
.\.venv\Scripts\python.exe run_eval.py clones tmp\new_clonal_cases\manifest.json
```

## Synthetic topology recovery under read-count noise

Run `python -m evaluation.phylogeny_validation` from `ml` with the clonal service dependencies. Seed 731 generated 12 independent replicates per truth and depth, with three bulk samples, three clones, 12 mutations per clone, binomial reads, purity 0.8, diploid CN and multiplicity 1. Clustering and tree inference received no truth labels. The evaluator requires exact mutation-cluster correspondence before crediting topology recovery. Read depth is per mutation per sample.

| Ground-truth tree | Read depth | Exact clusters | Truth among feasible candidates | Truth selected |
|---|---:|---:|---:|---:|
| Linear | 4,096 | 12/12 | 12/12 | 12/12 |
| Linear | 512 | 10/12 | 10/12 | 10/12 |
| Linear | 96 | 0/12 | 0/12 | 0/12 |
| Linear | 32 | 0/12 | 0/12 | 0/12 |
| Branching | 4,096 | 12/12 | 12/12 | 12/12 |
| Branching | 512 | 11/12 | 11/12 | 11/12 |
| Branching | 96 | 10/12 | 10/12 | 6/12 |
| Branching | 32 | 1/12 | 1/12 | 0/12 |

At low depth the existing GMM frequently loses exact cluster membership. The branching cases also illustrate how interval-feasible alternatives can persist after the correct clusters are recovered. Two noiseless synthetic fixtures recover the linear and branching trees and their exclusive fractions. This evaluation uses synthetic truth only. Patient-level biological ancestry remains unvalidated.

## Remaining scientific boundaries

Read-count assignment stability and joint topology support condition on the model assumptions; neither is calibrated ancestry confidence. Copy-number-state fractions are assumed independent of mutation carrier status. The AML SciClone comparison validates only clustering agreement with published model-derived labels. The Zenodo dataset includes single-cell genotypes and clone annotations, but the distributed files do not include per-sample WES purity estimates, and only a subset of bulk mutation records can be linked unambiguously to single-cell variants. It therefore does not establish absolute patient CCF accuracy or calibrated biological ancestry confidence. These claims remain conditional until matched purity, copy-number, multiplicity and independent lineage truth are evaluated.

Assay-derived rates require caller-supplied quantitative observations and matching source records. No actual response cohort, verified assay dataset or clinical calibration is bundled. Missing data remain unavailable or unknown. Simulations do not prescribe treatment or estimate response from genotype. Parameter sensitivity uses explicit hypothetical ranges.

MAF/VCF normalization, signature fitting and pathway/prediction implementations remain in the other team's service scope.
