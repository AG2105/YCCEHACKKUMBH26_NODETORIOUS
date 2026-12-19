# Extended research evaluation

These offline analyses use different targets. A cosine for reconstruction measures how closely a spectrum can be reproduced. Exposure cosine compares two inferred weight vectors. Neither measures treatment accuracy.

| Evaluation | Coverage | Result |
|---|---|---|
| Historical PCAWG SBS label prediction | 2,779 specimens, 2,659 donors, one unlinked specimen excluded | Mean cosine 0.920843, median 0.960728, 73.05% at least 0.90, spectrum cosine 0.955461 |
| PCAWG ID83 reconstruction | 2,779 nonempty spectra, one empty | Mean cosine 0.972034, median 0.992755 |
| AML28 primary and relapse | 804 loci, five published clusters | Three of ten pairs reverse median VAF order |
| GEO residual disease | 306 discovery and 182 validation samples, 20 missing outcomes excluded | AUROC 0.653231, Brier 0.172404 vs 0.179495 for discovery prevalence |
| INSPECTumours example table | 1,462 measurements, 130 animal trajectories | Final volume MAE in mm³ of 599.70 for log-linear growth, 404.07 for last observation and 242.96 for the recent interval |

## Interpretation

The historical model uses SBS96 proportions, log mutation count and tumour type. Five-fold cross-validation groups samples by donor. Extra Trees learns historical SigProfiler assignments using other donors. The published reference model may itself have used the whole cohort. This evaluates label reproduction within PCAWG. Independent external validation remains open. The original unsupervised forward comparison with COSMIC v3.6 remains 0.445562. The supervised model is offline and does not replace the API fitter.

The ID83 audit uses the second complete ZIP member in the pinned PCAWG prefix, checks its CRC and fits COSMIC v3.6 GRCh37 by nonnegative least squares. Published counts bypass raw variant classification. Mixed profiles in the API report counts for anchored simple indels separately from SBS weights. The classifier needs independent raw-call concordance testing. Unanchored alleles require normalization. The API still requires an accepted SBS and a matching indexed FASTA.

AML ordering uses paired copy-neutral, adequate-depth mutations. Median VAF order can change with sampling or measurement error. Parent links cannot be validated from these labels. Measured clone prevalences and independent lineage labels are missing.

The [discovery cohort](https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE25055) and [validation cohort](https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE25065) have distinct sample accessions. Patient identity across studies cannot be independently verified from accessions. Logistic regression uses ER, PR, clinical T and nodal stage and grade. Five-fold sigmoid calibration uses discovery samples only. Validation residual disease prevalence is 76.92% and mean predicted risk is 81.50%. This outcome concerns combination therapy. It does not establish clone-specific resistance or clinical utility.

The [INSPECTumours example](https://rdrr.io/cran/INSPECTumours/src/R/data.R) supplies animal volumes by day. The last measurement is withheld. The simulator projects total volume from the penultimate measurement. The recent rate uses the last two available observations and was chosen after inspecting the first evaluation. It needs independent replication. Dates represent days after implantation. Drug start times, dosing and clone-specific effects are not inferred.

## Reproduce from the repository root in PowerShell

Use the existing environment and pinned PCAWG inputs. The outcome and indel scripts retrieve checksum-verified inputs when absent.

~~~powershell
$env:PYTHONPATH = "$pwd\ml;$pwd"
ml\.venv\Scripts\python.exe -m ml.signatures.pcawg_download
ml\.venv\Scripts\python.exe ml/scripts/fetch_clonal_validation.py
ml\.venv\Scripts\python.exe -m ml.signatures.historical_audit
ml\.venv\Scripts\python.exe -m evaluation.id83
ml\.venv\Scripts\python.exe -m evaluation.outcomes
ml\.venv\Scripts\python.exe -m pytest ml/tests ml/signatures/tests -q
~~~

For the separate full-reference check, run python -m ml.signatures.pcawg vcf only when no other downloader uses that cache. The command verifies the archive before extraction and writes the local audit to ml/signatures/pcawg_cache/vcf.json. A partial download is insufficient evidence of a passed check.
