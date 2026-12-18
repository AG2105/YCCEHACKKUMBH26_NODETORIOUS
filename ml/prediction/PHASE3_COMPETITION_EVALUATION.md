# MED-03 Phase 3 predictive comparison

**Official predictive-lift gate: BLOCKED.** On the historical METABRIC replay, the training-selected mutation-plus-ORA model achieved **0.8132 AUROC**, versus **0.6515** for the matched ten-gene baseline. The paired increase was **0.1617** (95% CI **0.0730–0.2541**). The replay uses the same 235 patients for every model. Mutational signature features and independent TCGA/DepMap evaluation remain unavailable. Frozen `panel-0.1.0.json` and the existing signature, pathway, predictor and contract interfaces are preserved.

## Endpoint and cohort feasibility

The fallback endpoint is the recorded METABRIC `CLAUDIN_SUBTYPE` Basal class versus Her2, LumA, LumB, Normal and claudin-low in confirmed primary breast tumours. The assay is METABRIC_173 targeted sequencing aligned to GRCh37. The existing pinned cBioPortal DataHub revision `86690e1ed9752b1dcd50b5657f5f05eafa4b6b78` supplies six verified inputs. Sequencing is confirmed against both the panel matrix and the sequenced case list. Of 2,509 samples in the clinical release, 2,433 are confirmed eligible primary panel samples and 1,898 have one of the six defined outcomes. The model footprint contains 168 approved indicators after the frozen cross-release exclusions. A zero denotes no retained reportable mutation on the confirmed assay. It does not establish complete coverage at every locus. No germline or synthetic mixture data enter the models. [Pinned METABRIC DataHub release](https://github.com/cBioPortal/datahub/tree/86690e1ed9752b1dcd50b5657f5f05eafa4b6b78/public/brca_metabric) · [Cohort publication](https://www.nature.com/articles/ncomms11479)

For a joint competition analysis, the required panel is a verified one-to-one sample linkage between a prespecified endpoint, callable somatic gene inputs, and patient- or model-derived mutational spectra or activities with a verified assay-specific opportunity basis. All candidates must have the same feature availability and be split by independent patient or model before fitting. The internal METABRIC assay fails the signature criterion. The existing SBS96 WGS implementation deliberately rejects declared non-WGS inputs. TCGA-BRCA whole-exome MAFs and public expression-derived subtypes are available, and published work uses assay-specific WES spectra. The repository has no verified matched WES feature/callability snapshot against the selected outcome or competition split. The local PCAWG whole-genome spectra contain 2,780 published specimens, including 91 BRCA-US specimens, 89 marked primary. This smaller WGS resource does not establish joint access to the required assay-matched coding variant calls. An RNA PAM50 endpoint also needs explicit harmonization to METABRIC `CLAUDIN_SUBTYPE`. [GDC MAF documentation](https://docs.gdc.cancer.gov/Data/File_Formats/MAF_Format/) · [PCAWG study](https://www.nature.com/articles/s41586-020-1969-6) · [TCGA-BRCA subtype study](https://www.nature.com/articles/s42003-022-03559-7)

The public cBioPortal TCGA clinical attribute endpoint returned `SUBTYPE`, but the pinned sample TSV did not contain that field. The Xena clinical transfer timed out during name resolution and its storage mirror returned HTTP 403. No WGS–subtype sample join was verified. DepMap lists mutation data, WGS and WES profiles, ID-mapping tables and public PRISM viability data. Its similarly named global signatures include genomic summaries such as MSI, ploidy and chromosomal instability; these fields cannot substitute for COSMIC SBS96 or ID83 exposures. No matched three-way cohort with a prespecified drug, screen, assay provenance and usable COSMIC features was assembled in this run. Independent external validation, the signature-only ablation and the full signature-plus-mutation-plus-network ablation are **BLOCKED**. No external predictions were made. [DepMap data catalogue](https://depmap.org/portal/data_page/) · [Global genomic feature definitions](https://forum.depmap.org/t/announcing-the-24q2-release/3312) · [PRISM assay](https://depmap.org/repurposing/)

## Split, feature and calibration protocol

| Partition | METABRIC cohorts | Patients | Basal |
|---|---|---:|---:|
| Train and repeated CV | 1–3 | 1,497 | 148 |
| Intercept calibration and threshold | 5 | 166 | 18 |
| Locked historical replay | 4 | 235 | 33 |

Assignments use the existing deterministic one-row-per-patient resolver and validate no cross-partition overlap. Cohort 4 was reported in previous Phase 3 work, so this is a retrospective replay. The new code chooses models on cohorts 1–3, uses cohort 5 solely for calibration and thresholding, and writes the winning artifact before reading replay outcomes for scoring. No results from cohort 4 select the feature group, estimator, calibration, threshold or feature set. The metrics JSON includes ordered patient-set hashes and the seed-level CV results. [Previous frozen evaluation](EVALUATION.md)

The ten indicators use the project’s fixed PIK3CA, AKT1, ERBB2, ERBB3, EGFR, KRAS, NRAS, HRAS, BRAF and ALK baseline. The broader panel uses the same 168 retained coding-variant indicators for every model containing that group. Direct features count affected members in the four Reactome sets fixed by the earlier METABRIC study. ORA features use negative log raw hypergeometric overlap p for those four sets in the 168-gene assay background, with the inclusive upper tail. These are predictive inputs, with no significance threshold and no reuse of q values. The network features use weighted restart diffusion and degree-background-centered excess mean over full membership of the same Reactome pathways. The four per-gene projection vectors are label-free and their patient-level average reproduces the linear walk within the solve tolerance. The primary graph uses the verified 204-node STRING 12.0 subgraph with edge threshold 700 and restart 0.35. The coverage ablation restricts the same graph to assayed genes and refits using identical splits. Empty confirmed mutation sets get all-zero features. Unknown or unassayed inputs cannot silently become zeros at inference. [Phase 2 network validation](../pathways/NETWORK_VALIDATION.md)

Each eligible feature group compares L2 logistic regression, averaged elastic-net logistic SGD, and shallow gradient boosting on identical four-fold stratified CV with split seeds 42, 731 and 2026. Scaling is fitted in each training fold. No outcome reweighting or oversampling was used. Regularization and model family are chosen by mean training CV AUROC. The assay-only restricted graph is a prespecified sensitivity analysis. The winning primary feature group is also chosen by training CV AUROC. Calibration adjusts just the intercept to match cohort-5 prevalence. The largest probability threshold maximizing cohort-5 balanced accuracy is used for classification. The constant prior keeps its training prevalence and 0.5 threshold. The earlier SAGA screening attempt was stopped for runtime before replay evaluation, and the final pre-replay grid uses averaged SGD. Some elastic-net SGD candidates reached their iteration cap; the report retains their measured cross-validation results and does not claim optimizer convergence.

## Historical cohort-4 results

Average precision is the stepwise AUPRC summary. Parentheses show 95% stratified patient-bootstrap intervals from 2,000 draws. The [metrics JSON](competition_evaluation.json) contains intervals for all six metrics, paired differences, per-seed folds and patient-level replay outputs without identifiers. Intervals are conditional on the fitted models and historical cohort. They do not capture model-refit or deployment uncertainty.

| Feature group | AUROC (95% CI) | AUPRC | Balanced accuracy | Sensitivity | Specificity | Brier |
|---|---:|---:|---:|---:|---:|---:|
| Constant prior | .5000 (.5000–.5000) | .1404 | .5000 | .0000 | 1.0000 | .1224 |
| Ten-gene L2 | .6515 (.5597–.7354) | .2294 | .6492 | .8182 | .4802 | .1157 |
| Mutation panel | .8011 (.7132–.8790) | .4125 | .7668 | .6970 | .8366 | .1028 |
| Direct Reactome | .8061 (.7260–.8735) | .3667 | .7680 | .8182 | .7178 | .1096 |
| ORA | .7848 (.7012–.8579) | .3825 | .7018 | .6364 | .7673 | .1079 |
| Network | .7458 (.6554–.8288) | .3479 | .6542 | .5758 | .7327 | .1106 |
| Mutation + direct Reactome | .8210 (.7327–.8931) | .4615 | .7668 | .6970 | .8366 | .1011 |
| **Mutation + ORA, training-selected** | **.8132 (.7390–.8794)** | **.3741** | **.7652** | **.7879** | **.7426** | **.1045** |
| Mutation + network | .8072 (.7318–.8750) | .3442 | .7668 | .6970 | .8366 | .1048 |
| Mutation + direct + network | .8258 (.7476–.8937) | .3975 | .7646 | .7273 | .8020 | .1039 |
| Mutation + direct + assay-only network | .8239 (.7471–.8910) | .3922 | .7646 | .7273 | .8020 | .1042 |

The selected model is a 45-stage depth-one gradient booster. Its seed-mean training CV AUROCs were .8562, .8548 and .8572. Its development threshold is .166638. Against the ten-gene comparator, AUPRC increased .1447 (95% CI .0212–.2898) and Brier decreased .0112 (95% CI −.0198 to −.0024). The broader mutation panel already gained .1496 AUROC (95% CI .0488–.2494) over ten genes. The additional ORA gain over that panel was .0122 (95% CI −.0411–.0678), with lower AUPRC on replay (.3741 versus .4125). The previously frozen model reported .7777 AUROC on the same historical partition. The new comparison used its own training-only model selection and development calibration, while the absolute old versus new scores remain historical.

The network did **not** establish an incremental AUROC benefit. Adding network to the panel changed AUROC by .0062 (95% CI −.0296–.0465). Adding it to mutation plus direct features changed AUROC by .0049 (−.0305–.0421) but worsened Brier by .0028 (.0005–.0052). The assay-only ablation reduced the graph from 204 nodes and 874 edges to 168 and 551. Its paired AUROC change was −.0020 (−.0135–.0080). These are comparisons between feature pipelines that independently select an estimator on training data. They do not isolate biological mechanisms or validate genome-wide network coverage. The model with the highest **replay** AUROC was not promoted because replay performance was outside the selection rule.

## Saved model and inference

[`competition-panel-0.2.0-research.json`](competition-panel-0.2.0-research.json) has SHA-256 `115e0f6b0ae08467a6ae84321f40c94ab350fc78a1f8aba0ffc93f12f7923158`. It embeds the complete feature order, scaling, trees, calibration, threshold, assay rules and source pins. Its standalone predictions matched all 235 replay probabilities within `1e-12`. Cold load took **1.365 ms median** and **1.637 ms p95** over 40 trials, with **159,824 bytes** peak traced Python allocation. Warm prediction took **1.838 ms median** and **3.003 ms p95** over 100 trials, with **64,933 bytes** peak traced Python allocation. These timings exclude HTTP, ingestion and mutation calling. They do not measure native allocation peaks. [Python integration handoff](PHASE3_COMPETITION_INTEGRATION.md)

## Reproduction

Run from the repository root. The Phase 2 STRING panel resource and the pinned METABRIC files must be available. Preserve the existing Python and numerical package versions recorded in the artifact. Use a fresh output directory.

```powershell
python -B -m ml.pathways.cli download
python -B -m ml.pathways.string_graph download
python -B -m ml.prediction.cli download
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -m ml.prediction.competition_evaluation --output "$env:TEMP/med03-phase3-replay"
Remove-Item Env:OPENBLAS_NUM_THREADS,Env:OMP_NUM_THREADS -ErrorAction SilentlyContinue
$env:PYTHONPATH = "$pwd/ml/tests;$pwd/ml;$pwd"
$env:MED03_NO_TRAIN = '1'
python -B -m pytest --import-mode=importlib -q -ra
python -B contracts/python/validate.py
python -m ruff check --no-cache ml/prediction
python -m ruff format --check --no-cache ml/prediction
foreach ($section in 'signatures', 'panel', 'pathways') {
    python -B -m ml.profiling.benchmark $section "$env:TEMP/phase3-frozen-$section.json"
}
```

Before implementation, **223 Python tests passed**. With six new tests, **229 passed**. Checks cover independent ORA math, equivalence of projected and direct sparse walks, linear/tree export equivalence, calibration, bootstrap metrics, assay validation and cache invalidation on checksum mismatch. Shared contract validation passed **29 schemas and 68 fixtures**. All 15 frozen profiling fingerprints matched. Prediction Ruff lint and formatting passed, and whole-ML lint retained 13 pre-existing findings. The frozen panel retained SHA-256 `3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d`.
