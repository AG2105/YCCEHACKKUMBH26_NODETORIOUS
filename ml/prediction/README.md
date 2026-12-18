# MED-03 Phase 3 • Basal subtype classification

## Target decision

The [ML API notes](../docs/API_CONTRACT.md) and [reserved route](../app/api/routes/predictions.py) explicitly identify subtype classification. The [evaluation template](../../EVAL_REPORT.md) asks for a ten-oncogene baseline, AUROC or C-index and paired improvement. The [baseline stub](../app/engines/prediction/baseline.py) calls for a prespecified binary panel. The original competition brief was unavailable in the checkout and could not be independently located. No official list of ten genes, specific subtype, survival endpoint or treatment label was verified. The [team plan](../../docs/TEAM_OWNERSHIP.md) assigns resistance and simulation separately.

**Proposed research endpoint.** Among METABRIC primary breast tumours with a known published PAM50 plus claudin-low classification, distinguish the recorded Basal class from the other five named classes using only targeted somatic mutation calls. This is cross-sectional classification of a recorded expression-based subtype. It cannot establish triple-negative status, drug sensitivity, resistance, survival or prognosis.

## Source selection and access

* **Selected:** [cBioPortal METABRIC snapshot](https://github.com/cBioPortal/datahub/tree/86690e1ed9752b1dcd50b5657f5f05eafa4b6b78/public/brca_metabric), [panel](https://www.cbioportal.org/api/gene-panels/METABRIC_173), [Pereira et al. 2016](https://doi.org/10.1038/ncomms11479), [Curtis et al. 2012](https://doi.org/10.1038/nature10983), [Rueda et al. 2019](https://doi.org/10.1038/s41586-019-1007-8). Public deidentified files, no credentials. The [portal FAQ](https://docs.cbioportal.org/user-guide/faq/) gives ODC Open Database License terms by default with attribution to original studies. No separate commercial restriction was found in this study's metadata. Review applicable redistribution obligations before sharing derived databases. The mutation file is about 4 MB, GRCh37. See [evaluation](EVALUATION.md) for selection counts and missingness.
* **Alternative examined:** [ICGC PCAWG open WGS](https://docs.icgc-argo.org/docs/data-access/icgc-25k-data), hs37d5/GRCh37, Phase 1B WGS SBS96 and histology. All 86 lung rows in the PCAWG activity table matched sample metadata. All 48 squamous tumours came from LUSC-US and all 38 adenocarcinomas from LUAD-US. Project completely separates labels. No project-independent subtype evaluation is possible in that subset. Public read access does not imply unrestricted redistribution. No patient-level data from this alternative enters the model.

## Reproduction

From repository root with Python 3.11.9, NumPy 2.3.5, SciPy 1.17.1 and scikit-learn 1.8.0. The single CLI download for METABRIC uses the pinned Datahub revision and an exact sorted-symbol checksum for the mutable panel endpoint. It fails on changed inputs. The Reactome download also verifies pinned HGNC and Reactome digests.

```powershell
python -m pip install -r requirements-ml.txt -r contracts/python/requirements.txt numpy==2.3.5 scipy==1.17.1 scikit-learn==1.8.0 ruff==0.17.8
python -B -m ml.pathways.cli download
python -B -m ml.prediction.cli download
python -B -m ml.prediction.cli evaluate --output ml/prediction/data/replay
python -B -m pytest -q ml/prediction/tests ml/pathways/tests ml/signatures/tests
python -m ruff check --no-cache ml/prediction
python -m ruff format --check --no-cache ml/prediction
```

Use a new output directory on each run. The ignored data directory contains raw files. Keep split.json local as it contains deidentified patient and sample IDs. evaluation.json stores the per-file source, raw SHA-256, pin, local file time, cohort counts and split hashes, feature order, coefficients, intercepts, decision thresholds, metrics and paired intervals. File times can vary across downloads. The data-dependent test skips when input snapshots are absent.

## Feature and split protocol

Use only confirmed primary METABRIC_173 specimens. Each clinical sample must match a unique patient record. A repeated eligible patient contributes the lexicographically first sample ID. Conflicting cohort or label assignments fail. Fixed COHORT values assign patients to disjoint partitions. Labels and IDs, cohort, receptor tests, expression, treatment, grade, stage and follow-up never enter predictors.

Each binary feature indicates at least one reported MAF call in a gene. The exact allowlist is in [dataset.py](dataset.py) and the results JSON. It includes missense, nonsense, nonstop, frameshift, in-frame insertion/deletion, canonical splice-site and translation-start calls. Silent, intronic, UTR and splice-region-only calls are excluded. Zero means no retained reported event on a confirmed panel. Locus-level callability is unavailable. Five legacy strings (GPR124, HIST1H2BC, LARGE, MLL2, MLLT4) have no exact approved panel match. The current names ADGRA2, H2BC4, LARGE1, KMT2D and AFDN are excluded from the feature schema. No inferred alias conversion.

* **Prior** uses the training prevalence as a constant probability and predicts the majority class.
* **Ten** uses PIK3CA, AKT1, ERBB2, ERBB3, EGFR, KRAS, NRAS, HRAS, BRAF and ALK. This investigator-defined comparator was fixed before fitting after inspection of assay coverage and aggregate mutation counts. It is neither a verified contest gene list nor a frequency ranking. Training had no qualifying HRAS event.
* **Panel** uses the 168 exact-match genes without predictive feature selection.
* **Panel + Reactome** adds distinct mutated-gene overlap counts from Phase 2 Reactome 92 and HGNC 2026-12-01 for apoptosis, cell cycle, DNA repair and receptor tyrosine kinase signaling. These are fixed sums of panel indicators. They can change regularization but add no independent measurements. Whole-genome opportunity assumptions from Phase 1 and a genome-wide enrichment background from Phase 2 are inappropriate for this assay. No SBS exposures, enrichment significance or functional disruption scores are used.

No imputation or resampling precedes splitting. The model uses L2 logistic regression, C=1, unweighted likelihood, raw binary and count features, training-only intercept and coefficients. The Basal decision threshold equals training prevalence to weight sensitivity and specificity more equally. This affects balanced accuracy, not rankings or Brier score. No tuning, rescaling or probability calibration was performed on held-out data.

## Contract review

[PredictionResult v1](../../contracts/v1/PredictionResult.schema.json) supports research classification. The evaluation validates a held-out example from each model against the shared validator. The class probability vector uses Basal and Other, continuousResponse and uncertainty are null, and featureContributions is empty. The warning records the threshold because the selected class can differ from the maximum-probability class. Population performance intervals do not represent individual uncertainty.

Proposal for Pallav: retain v1, then agree on structured decisionThreshold, positiveClassId, subtype vocabulary and exclusions, training dataset revision, assay/build requirements, calibration status and a feature manifest digest. The reserved API input lacks the confirmed panel and mutation calls this model requires. Keep offline until input eligibility and units are agreed. No route or shared definition was changed.
