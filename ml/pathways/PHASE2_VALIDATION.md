# MED-03 Phase 2 scientific validation

**The seven-gene result reproduced.** All 32 rows at BH q ≤ 0.05 matched the prior report exactly, including order, overlaps and statistics. The broad DNA Repair pathway (R-HSA-73894) contained all seven genes among 306 members (p = 1.00085e−11, q = 1.51350e−9). Disease-specific names are database labels. Membership alone cannot establish binding impairment, loss of function, causality, treatment response or prognosis.

## Evidence and scope

Fresh downloads on 2026-12-18 UTC from [Reactome v92](https://download.reactome.org/92/ReactomePathways.gmt.zip) and [HGNC 2026-12-01](https://storage.googleapis.com/public-download-files/hgnc/archive/archive/monthly/tsv/hgnc_complete_set_2026-12-01.tsv) matched both [pinned SHA-256 digests](references.py). Re-reading the raw GMT and approved HGNC rows confirmed all 2,751 IDs, names and membership sets. Exact approved matches retained 11,296 annotated symbols out of 45,585 approved. The join excluded 431 distinct reference strings. Snapshot dates differ, so historical names and nonhuman entries can be lost.

The demonstration used BRCA1 (HGNC:1100), BRCA2 (1101), RAD51 (9817), PALB2 (26144), BARD1 (952), RAD51C (9820) and RAD51D (9823). No aliases were substituted.

* **Background.** The annotated universe is appropriate for this conditional demonstration and the uniform null. For an assay, prespecify all eligible callable genes. Adding approved but unannotated MYH7 left the default draw at 7/11,296 and changed the explicit draw to 8/11,297 when included in both lists. Both modes reported it. Missing annotation is not evidence of absence.
* **Multiplicity.** The engine tested 2,722 nonconstant pathways including zero overlaps. These comprised 2,469 distinct full membership sets. The 32 hits represented 27 such sets. All IDs remained in BH. Shared genes and nested pathways make hits dependent and can amplify a single signal.
* **Arithmetic.** Across all tests, maximum absolute p-value differences were 1.11e−16 against integer combinations summed over the inclusive upper tail and zero against one-sided SciPy Fisher tests. Statsmodels BH on the integer-derived probabilities differed by at most 2.22e−16 from engine q-values. The integer check avoids reliance on shared SciPy internals.

## Controls and empirical null

Seven annotated genes per list, same universe and correction. Full panels are in [validation.py](validation.py). Positive sets were chosen for known pathway membership and cannot estimate predictive accuracy.

| Control | Target | Overlap | Target q | Total hits |
|---|---|---:|---:|---:|
| Excision repair | R-HSA-5696398 Nucleotide Excision Repair | 7 | 5.44346e−12 | 8 |
| Glycolytic enzymes | R-HSA-70171 Glycolysis | 7 | 9.54262e−13 | 8 |
| Complement genes | R-HSA-166658 Complement cascade | 7 | 3.00259e−11 | 8 |
| Mixed A | R-HSA-73894 DNA Repair | 0 | 1 | 1 |
| Mixed B | R-HSA-73894 DNA Repair | 0 | 1 | 0 |

Mixed A also contained ALB and CYP3A4, two of ten Prednisone ADME members (R-HSA-9757110, p = 1.47783e−5, q = 0.04023). Unrelated-to-repair controls can share other annotations.

**73/10,000 draws (0.73%, exact 95% binomial interval 0.57–0.92%)** had at least one BH discovery. There were 266 calls in total, maximum 75 in one draw. Under this complete null the chance of any rejection equals FDR. This result is specific to uniform seven-gene sampling. It does not establish error control under real mutation biases, gene length, assay coverage or arbitrary dependence.

NumPy seed 42 sampled seven distinct genes per draw from the sorted universe. The simulation cached exact combinatorial tails and applied the BH step-up rule across all 2,722 tests. The first ten draws and first positive draw were checked against the engine. No threshold tuning or removal of hits.

<details>
<summary>All 32 significant Reactome pathways, ordered by q then p then ID</summary>

Overlap is query hits divided by eligible pathway size. Values are rounded for display.

| ID | Reactome name | Overlap | p | BH q | Genes |
|---|---|---:|---:|---:|---|
| R-HSA-9709603 | Impaired BRCA2 binding to PALB2 | 7/24 | 7.44684e-20 | 5.63064e-17 | All seven |
| R-HSA-9701192 | Defective homologous recombination repair (HRR) due to BRCA1 loss of function | 7/25 | 1.03428e-19 | 5.63064e-17 | All seven |
| R-HSA-9701193 | Defective homologous recombination repair (HRR) due to PALB2 loss of function | 7/25 | 1.03428e-19 | 5.63064e-17 | All seven |
| R-HSA-9704331 | Defective HDR through Homologous Recombination Repair (HRR) due to PALB2 loss of BRCA1 binding function | 7/25 | 1.03428e-19 | 5.63064e-17 | All seven |
| R-HSA-9704646 | Defective HDR through Homologous Recombination Repair (HRR) due to PALB2 loss of BRCA2/RAD51/RAD51C binding function | 7/25 | 1.03428e-19 | 5.63064e-17 | All seven |
| R-HSA-5693554 | Resolution of D-loop Structures through Synthesis-Dependent Strand Annealing (SDSA) | 7/27 | 1.91070e-19 | 8.66822e-17 | All seven |
| R-HSA-5693568 | Resolution of D-loop Structures through Holliday Junction Intermediates | 7/35 | 1.44686e-18 | 5.62622e-16 | All seven |
| R-HSA-5693537 | Resolution of D-Loop Structures | 7/36 | 1.79610e-18 | 6.11124e-16 | All seven |
| R-HSA-9675136 | Diseases of DNA Double-Strand Break Repair | 7/41 | 4.83726e-18 | 1.31670e-15 | All seven |
| R-HSA-9701190 | Defective homologous recombination repair (HRR) due to BRCA2 loss of function | 7/41 | 4.83726e-18 | 1.31670e-15 | All seven |
| R-HSA-5693579 | Homologous DNA Pairing and Strand Exchange | 7/43 | 6.93340e-18 | 1.71570e-15 | All seven |
| R-HSA-9675135 | Diseases of DNA repair | 7/51 | 2.49104e-17 | 5.65051e-15 | All seven |
| R-HSA-5685942 | HDR through Homologous Recombination (HRR) | 7/69 | 2.32138e-16 | 4.86060e-14 | All seven |
| R-HSA-5693567 | HDR through Homologous Recombination (HRR) or Single Strand Annealing (SSA) | 7/113 | 8.30962e-15 | 1.61563e-12 | All seven |
| R-HSA-5693616 | Presynaptic phase of homologous DNA pairing and strand exchange | 6/40 | 9.30004e-15 | 1.68765e-12 | BARD1, BRCA1, BRCA2, RAD51, RAD51C, RAD51D |
| R-HSA-5693538 | Homology Directed Repair | 7/119 | 1.20528e-14 | 2.05049e-12 | All seven |
| R-HSA-5693532 | DNA Double-Strand Break Repair | 7/149 | 6.03281e-14 | 9.65959e-12 | All seven |
| R-HSA-73894 | DNA Repair | 7/306 | 1.00085e-11 | 1.51350e-9 | All seven |
| R-HSA-9709570 | Impaired BRCA2 binding to RAD51 | 4/35 | 2.68501e-9 | 3.84663e-7 | BARD1, BRCA1, BRCA2, RAD51 |
| R-HSA-912446 | Meiotic recombination | 4/55 | 1.74149e-8 | 2.37016e-6 | BRCA1, BRCA2, RAD51, RAD51C |
| R-HSA-1500620 | Meiosis | 4/87 | 1.12884e-7 | 1.46319e-5 | BRCA1, BRCA2, RAD51, RAD51C |
| R-HSA-9663199 | Defective DNA double strand break response due to BRCA1 loss of function | 2/2 | 3.29184e-7 | 3.89582e-5 | BARD1, BRCA1 |
| R-HSA-9699150 | Defective DNA double strand break response due to BARD1 loss of function | 2/2 | 3.29184e-7 | 3.89582e-5 | BARD1, BRCA1 |
| R-HSA-1474165 | Reproduction | 4/124 | 4.72010e-7 | 5.35338e-5 | BRCA1, BRCA2, RAD51, RAD51C |
| R-HSA-5685938 | HDR through Single Strand Annealing (SSA) | 3/37 | 1.12216e-6 | 1.22181e-4 | BARD1, BRCA1, RAD51 |
| R-HSA-1643685 | Disease | 7/1874 | 3.42649e-6 | 3.58727e-4 | All seven |
| R-HSA-1640170 | Cell Cycle | 5/643 | 1.12305e-5 | 1.13220e-3 | BARD1, BRCA1, BRCA2, RAD51, RAD51C |
| R-HSA-5689901 | Metalloprotease DUBs | 2/28 | 1.23480e-4 | 1.20040e-2 | BARD1, BRCA1 |
| R-HSA-8953750 | Transcriptional Regulation by E2F6 | 2/34 | 1.82935e-4 | 1.71707e-2 | BRCA1, RAD51 |
| R-HSA-5693571 | Nonhomologous End-Joining (NHEJ) | 2/48 | 3.66308e-4 | 3.32364e-2 | BARD1, BRCA1 |
| R-HSA-5693565 | Recruitment and ATM-mediated phosphorylation of repair and signaling proteins at DNA double strand breaks | 2/57 | 5.16910e-4 | 4.53880e-2 | BARD1, BRCA1 |
| R-HSA-5693606 | DNA Double Strand Break Response | 2/58 | 5.35213e-4 | 4.55265e-2 | BARD1, BRCA1 |

</details>

## Contract proposal for Pallav

The shared v1 validator accepted the 32-hit export. All disruption scores and uncertainties were null, contribution and propagation arrays empty, with an ORA-only warning. The detailed report retains all tests. No schemas or routes changed.

For approval, add a versioned enrichment result alongside v1. Require integer backgroundSize, querySize and testedPathways, universe mode and SHA-256, mapped/unmapped symbols, test direction, adjustment method and threshold. Each row should carry ID, name, eligible pathwaySize, overlap count, intersecting symbols and finite pValue and qValue in [0,1]. Record database, release, URL, retrieval UTC, SHA-256 and engine version. Preserve null disruption scores unless independently estimated. Agree on fixtures and Python/Node validation with Pallav before migrating consumers.

## Reproduction

Run from repository root with Python 3.11. Use fresh result filenames. Statsmodels is a validation-only dependency. The validation script uses assertions, so run without Python optimization.

```powershell
python -m pip install -r requirements-ml.txt -r contracts/python/requirements.txt statsmodels==0.15.0 ruff==0.17.8
python -B -m ml.pathways.cli download
python -B -m ml.pathways.validation > phase2-validation.json
python -B -m pytest -q ml/signatures/tests ml/pathways/tests
python -m ruff check --no-cache ml/pathways
python -m ruff format --check --no-cache ml/pathways
python -m ruff check --no-cache ml/signatures --statistics
python -m ruff format --check --no-cache ml/signatures
```

**45 tests passed.** Phase 2 lint and formatting passed. Phase 1 lint failed with 27 existing findings (22 C408, 3 I001, 2 SIM905) and its formatting check flagged 13 files. No automatic fixes were applied to Phase 1.
