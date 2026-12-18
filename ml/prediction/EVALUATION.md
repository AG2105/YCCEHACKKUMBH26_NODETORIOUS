# METABRIC subtype evaluation • model 0.1.0

**On 235 held-out patients, the 168-gene logistic model achieved AUROC 0.778 versus 0.660 for the ten-gene comparator.** Four Reactome overlap counts did not improve discrimination. These are exploratory internal results on an existing breast cancer cohort.

## Cohort accounting

[cBioPortal Datahub](https://github.com/cBioPortal/datahub/tree/86690e1ed9752b1dcd50b5657f5f05eafa4b6b78/public/brca_metabric) revision 86690e1ed9752b1dcd50b5657f5f05eafa4b6b78, retrieved 2026-12-18 UTC. All six source files were downloaded again in a clean directory and verified. Feature version metabric-panel-v1. [Source terms, model definitions and reproduction](README.md).

The clinical table and MAF sequencing banner list 2,509 patients. Only 2,433 were confirmed by both the sequenced case list and panel matrix. We excluded the other 76 before checking labels. Of the confirmed patients, 529 lacked CLAUDIN_SUBTYPE and six were NC. No missing label was recoded as negative. The remaining 1,898 unique primary specimens include 199 Basal, 220 Her2, 679 LumA, 461 LumB, 140 Normal and 199 claudin-low. Normal is a recorded tumour subtype. No repeat specimens remained. Of 49 patients with all-zero retained features, 38 had no MAF row at all. Sequencing eligibility does not guarantee adequate depth at each locus.

| Partition | METABRIC cohort | Patients | Basal | Prevalence |
|---|---|---:|---:|---:|
| Train | 1, 2, 3 | 1,497 | 148 | 9.89% |
| Validation | 5 | 166 | 18 | 10.84% |
| Test | 4 | 235 | 33 | 14.04% |

Cohort class counts were inspected for feasibility before fixing the split. No model predictions were used to assign partitions. Validation and test were scored using the same training fit. Treat the current test set as seen for future development.

## Internal results

AP is average precision, a stepwise summary of the precision-recall curve. BA is balanced accuracy. Lower Brier scores are better. Brackets show paired patient-bootstrap percentile intervals for each test ranking metric.

| Model | Validation AUROC / AP | Test AUROC [95%] | Test AP [95%] | Test BA | Test Brier | Mean predicted Basal |
|---|---|---|---|---:|---:|---:|
| Prior | .500 / .108 | .500 [.500, .500] | .140 [.140, .140] | .500 | .1224 | 9.89% |
| Ten | .725 / .189 | .660 [.565, .745] | .246 [.181, .354] | .647 | .1166 | 9.92% |
| Panel | .870 / .433 | .778 [.689, .856] | .362 [.261, .516] | .730 | .1124 | 10.83% |
| Panel + Reactome | .867 / .417 | .777 [.689, .852] | .348 [.254, .493] | .727 | .1145 | 10.86% |

The paired AUROC difference for panel versus ten was +0.118 [0.021, 0.213]. The AP difference was +0.116 [−0.002, 0.267]. Adding Reactome to the panel changed AUROC by −0.0008 [−0.0096, 0.0093]. The larger panel includes other gene classes, so its advantage cannot be attributed to pathways. No multiplicity adjustment was applied to exploratory comparisons.

At the train-derived 9.89% threshold the panel identified 23 of 33 Basal cases, missed 10 and flagged 48 of 202 other tumours. Mean estimated probability was 10.83% versus 14.04% observed. The Brier comparison does not establish calibration. The threshold is for research comparison only.

Seed 42, 2,000 test resamples with replacement within class, same sampled patients for all models. The intervals condition on this case mix and fitted models. They exclude refitting uncertainty, class prevalence uncertainty and between-cohort variation. The prior's AP is fixed under stratification. Two runs reproduced splits, coefficients and metrics exactly.

## Limits

There are only 33 test positives. The missing labels are clustered by cohort, with no usable subtype in cohorts 6–9. Complete-case selection, historical treatment era, centre, specimen processing, expression and sequencing batches, purity, variant calling and differing matched-normal availability can affect results. COHORT is an imperfect proxy for these factors. All samples are breast tumours, limiting cross-tissue confounding and generalization. The result is specific to the combined PAM50 plus claudin-low labels and this assay. Test on an independent compatible cohort before drawing generalization conclusions. No clinical utility, treatment efficacy or outcome prediction has been validated.

**Checks:** 56 tests passed across Phase 1, Phase 2 and prediction, including 11 prediction cases. Ruff lint and formatting passed for ml/prediction. Shared contracts and API registrations were untouched.
