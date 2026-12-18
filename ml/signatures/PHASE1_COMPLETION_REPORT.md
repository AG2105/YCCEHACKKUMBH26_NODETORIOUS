# MED-03 Phase 1 validation completion

The stale FASTA index failure is fixed for plain FASTA files. Forward selection remains experimental and NNLS remains the SBS96 default. The original spectrum benchmark, saved Step 2 results, model versions, shared contracts and existing performance data were preserved. The independent results support the tested inputs. The official MED-03 acceptance rule and real-tumour exposure accuracy remain unverified.

| Validation | Scope | Main result |
|---|---|---|
| Synthetic SBS96 | 180 original spectra and 180 held-out GRCh37 VCFs | Forward exposure cosine **0.9124** on the original spectra and **0.9502** on held-out VCFs. |
| Real SBS96 | Ten PCAWG VCFs, their MAF conversions, and one complete aliquot from the native PCAWG MAF | Mean raw VCF–published spectrum cosine **0.999816**. The native MAF matched all 96 published counts exactly. |
| Synthetic ID83 | One all-channel fixture plus 36 mixtures and 133,200 indels | **100%** per-allele agreement with expected channels and SigProfiler. Mean exposure cosine **0.9852**. |
| Real ID83 | One native, matched PCAWG WGS aliquot with 670 indel rows | **669/669** accepted alleles matched SigProfiler. One duplicate was rejected. Published spectrum cosine was **0.999949** (L1 = 3). |

Full vectors, nonzero and zero channel differences, rejection reasons, synthetic truth and fit weights, checksums, and profiling results are in [the evaluation JSON](phase1_completion_results.json).

## FASTA index failure and fix

The regression first builds an index from a FASTA containing both `1` and `chr1`. It then rewrites the second contig as `MT` and sets the FASTA modification timestamp equal to the existing `.fai`. pyfaidx 0.9.4 only marks an index stale when the FASTA is strictly newer. The unchanged timestamp caused the updated input to fail with the old `chr1` alias. The forced-timestamp test failed before the fix and passed afterward. [Regression test](tests/test_real_vcf.py#L83)

For plain FASTA, SBS96 now checks index header names, sequence start offsets and contig end boundaries against the opened file before accepting the indexed reference. A verified mismatch triggers a rebuild in a temporary sibling directory, then a checked replacement of the old `.fai`. This adds no whole-genome scan on an ordinary, consistent indexed reference. pyfaidx retains its existing handling for BGZF inputs. SBS96 variant classification, build checks, coordinate conventions and fit algorithms were kept. The layout check does not authenticate a reference genome or detect a same-layout sequence substitution. The PCAWG run independently verified the pinned reference checksum. [Index lifecycle](fasta_index.py)

## Synthetic SBS96

The original seed-42 outputs matched the committed 180-sample benchmark and the previous independent replay. All three additional documented seeds also reproduced. The post-fix held-out rerun matched every VCF checksum, every 96-channel observation, and all scientific metrics in the [Step 2 audit](STEP2_INDEPENDENT_VALIDATION.md). The manifest SHA-256 remains `8689e239385ef7b9c247863ab04c7cec31fa43fddc2108dcbfb73136513edf18`.

| Input and measurement | NNLS | Sparse05 | Forward |
|---|---:|---:|---:|
| 180 original spectra, mean exposure cosine | 0.8616 | 0.8620 | 0.9124 |
| 180 independently generated VCFs, mean exposure cosine | 0.8875 | 0.8964 | 0.9502 |
| Held-out fraction with exposure cosine ≥0.90 | 77.78% | 80.56% | 87.22% |
| Held-out mean spectrum reconstruction cosine | 0.9788 | 0.9741 | 0.9682 |

Forward’s paired VCF mean had a 95% CI of 0.9366–0.9631. At 100 SNVs and five generating signatures, forward averaged 0.7271, with 5/20 samples reaching 0.90. The recovered exposure vectors are scored against generating weights. Those values are distinct from spectrum reconstruction cosine.

## Real SBS96

The full indexed GRCh37 hs37d5 reference was used for all ten PCAWG pilot VCFs and the ten MAFs derived from them. All 32,190 VCF alleles were accepted, with zero REF mismatches, rejected alleles, or non-SBS entries. Each derived MAF matched its VCF in parsed alleles and all 96 channels. The published vectors totalled 31,754 SBS calls. One specimen matched exactly at raw input. All 436 excess raw VCF counts occurred among adjacent one-base calls; removing those calls as a **diagnostic** yielded 10/10 exact published matches. Adjacency by itself does not determine whether calls are one multi-base event.

The complete first aliquot in the checksum-pinned native MAF prefix, `SP101724`, contained 16,168 rows. It yielded 15,273 accepted SBS calls, 894 non-SBS alleles and one duplicate rejection, with zero REF mismatches. All 96 SBS counts matched the published specimen spectrum. The earlier 6,429-row prefix also reproduced 6,341 SBS calls, 88 non-SBS records and zero rejections, with all SBS channels matching the MAF’s own `ref_context` annotations. The full MAF archive and paired native MAFs for the ten VCF specimens were outside this acquisition. [PCAWG source pins](pcawg_sources.json)

All three SBS96 fitters received the **same raw VCF-derived spectra** and the same 101-column COSMIC v3.6 GRCh37 matrix. No method or parameter was tuned against these samples. The compatibility check aligned rows by SBS96 label and normalized both catalogues. Of 65 shared signature IDs, 64 passed a profile cosine cutoff of 0.99999. The remaining shared ID, `SBS41`, had profile cosine 0.7655 and was inactive in the pilot's published activities. Among the 14 active historical labels in the pilot, 13 passed and historical `SBS40` has no exact v3.6 column. The exact-ID comparison assigns zero to missing IDs. The compatible-ID comparison reports remaining weight coverage so its higher cosines can be interpreted in context.

| Mean across ten specimens | NNLS | Sparse05 | Forward |
|---|---:|---:|---:|
| Observed vs reconstructed spectrum cosine | 0.9876 | 0.9611 | 0.9750 |
| Published activity agreement, all exact IDs | 0.2960 | 0.3087 | 0.5079 |
| Published activity agreement, compatible IDs only | 0.4133 | 0.4854 | 0.6832 |
| Fit weight retained in compatible IDs | 70.13% | 59.48% | 59.96% |
| Published weight retained in compatible IDs | 85.81% | 85.81% | 85.81% |
| Refit exposure cosine, raw vs published SBS96 counts | 0.9960 | 0.9164 | 0.9674 |
| Current vs historical reconstructed spectrum cosine | 0.9668 | 0.9566 | 0.9729 |

Historical activities are fitted estimates. These comparisons quantify agreement under catalogue and method differences and do not establish real generating exposures. [Real SBS96 runner](phase1_sbs_validation.py)

## Synthetic ID83

The repository already implements the 83-channel classifier and COSMIC ID fitting in [`ml/app/engines/signatures/indel.py`](../app/engines/signatures/indel.py). It assigns anchored simple insertions and deletions by length, affected base, repeat count and deletion microhomology. The official COSMIC v3.6 GRCh37 ID table passed the existing SHA-256 pin and contains 83 rows and 25 signatures. The classifier and fitter were kept. [COSMIC ID catalogue](https://cancer.sanger.ac.uk/signatures/id/) · [Official GRCh37 matrix](https://cog.sanger.ac.uk/cosmic-signatures-production/documents/COSMIC_v3.6_ID_GRCh37.txt)

The new VCF benchmark used seed `326158179`, Dirichlet(1) weights over 1, 3 or 5 ID signatures, all 25 candidates available to NNLS, and four independent mixtures in each of nine cells. It instantiated sampled channels as anchored variants in indexed artificial reference contexts and ran the VCF parser and existing ID83 catalogue. All 83 template variants and all 133,200 mixture variants agreed with the intended channels and with the upstream SigProfilerMatrixGenerator v1.6.0 per-allele classifier. The audit called its pinned classification function with no-strand bases and evaluated ID83 channels only. It also refit the same matrix with SciPy bounded-variable least squares. Across the synthetic mixtures the largest absolute residual difference was `6.54e-13` and the largest absolute coefficient difference was `1.64e-11`. Complex replacements, unanchored alleles, non-ACGT alleles and REF mismatches were tested separately and rejected. [ID83 audit runner](phase1_id_validation.py) · [SigProfiler upstream source](https://github.com/SigProfilerSuite/SigProfilerMatrixGenerator/blob/v1.6.0/SigProfilerMatrixGenerator/scripts/MutationMatrixGenerator.py)

| Indels | Generating signatures | Mean exposure cosine | Minimum exposure cosine | Cases ≥0.90 | Mean reconstruction cosine |
|---:|---:|---:|---:|---:|---:|
| 100 | 1 | 0.9799 | 0.9580 | 4/4 | 0.9610 |
| 100 | 3 | 0.9770 | 0.9506 | 4/4 | 0.9654 |
| 100 | 5 | 0.9186 | 0.8144 | 3/4 | 0.9361 |
| 1,000 | 1 | 0.9990 | 0.9982 | 4/4 | 0.9974 |
| 1,000 | 3 | 0.9973 | 0.9930 | 4/4 | 0.9972 |
| 1,000 | 5 | 0.9957 | 0.9905 | 4/4 | 0.9961 |
| 10,000 | 1 | 1.0000 | 1.0000 | 4/4 | 0.9998 |
| 10,000 | 3 | 0.9997 | 0.9991 | 4/4 | 0.9995 |
| 10,000 | 5 | 0.9997 | 0.9995 | 4/4 | 0.9995 |
| All | All | 0.9852 | 0.8144 | 35/36 | 0.9836 |

This design validates counting and fitting for controlled, anchored variants drawn from the same catalogue used for fitting. Four replicates per cell and artificial context templates limit generalization to correlated, differently represented or poorly normalized tumour calls.

## Real ID83

The native MAF aliquot for `SP101724` contained 478 deletions and 192 insertions. The audit used the indexed GRCh37 FASTA to restore the VCF anchor according to MAF insertion and deletion coordinates. It rejected one exact duplicate and found no REF mismatch. Each of the 669 accepted alleles matched the SigProfiler ID83 classification on the same local reference context, with a zero difference in the resulting 83-bin vectors. Non-ID MAF rows were tabulated by type outside this comparison.

The matched published spectrum contains 670 events. Computed minus published counts were `3:Del:R:0 +1`, `5:Del:R:0 −1` and `3:Del:M:1 −1`. All other bins matched. The published event-level assignments were unavailable, so no individual channel difference was attributed to a particular call. The 669-call ID fit reconstructed the observed spectrum at cosine **0.9924**. The independent bounded-variable least-squares control differed by `1.07e-14` in residual norm and at most `1.28e-13` per coefficient. A separate control fitting 2,779 nonempty *published* PCAWG ID83 spectra reproduced mean reconstruction cosine **0.9720**, with one empty spectrum excluded. Those published spectra bypass raw-call classification. Real ID exposure recovery is **BLOCKED** by the absence of known generating exposures or a verified matched activity truth set. [Published PCAWG controls](../../docs/EXTENDED_VALIDATION.md)

## Regression and remaining validation gaps

- **PASS.** All 215 Python tests passed in the isolated environment after installing the documented `ml/requirements-dev.txt`, supplying the verified COSMIC ID matrix, and using the project's pinned public-data fetcher. Pytest importlib mode plus the documented application imports and test-helper directory avoided a duplicate test-module name at collection. `MED03_NO_TRAIN=1` exercised the frozen predictor replay. Contract validation passed 28 schemas and 66 fixtures.
- **PASS.** All 15 signature, pathway and panel profiling outputs matched the saved fingerprints. The original benchmark, Step 2 verification artifacts, predictor panel and profiling baselines were left intact. The changed validation code passed Ruff. Whole-ML lint still reports 13 existing violations, and the tree contains existing formatting differences.
- **BLOCKED.** The original official MED-03 scoring rule, independent real exposure truth, complete matched native MAFs for the ten VCF specimens, and genome-wide raw ID83 concordance outside the tested MAF aliquot were outside the available evidence. The native MAF comparison used one complete aliquot and the VCF-to-MAF comparison used paired conversions. The full clinical applicability of either fitter was outside this validation.

## Reproduce

Run from the repository root. The pinned SBS matrices and the indexed hs37d5 FASTA must already be in the [documented cache locations](REAL_VCF_VALIDATION.md#L50). Retrieve the official ID matrix, the [SigProfiler v1.6.0 source file](https://raw.githubusercontent.com/SigProfilerSuite/SigProfilerMatrixGenerator/v1.6.0/SigProfilerMatrixGenerator/scripts/MutationMatrixGenerator.py), bytes `0–1572863` of the public consensus MAF, and bytes `0–456235` of the PCAWG WGS spectrum ZIP. The runner verifies the ID matrix, upstream classifier and input prefix SHA-256 values. The data files are for local validation and are omitted from the report artifacts. Source URLs and digests are in [the evaluation JSON](phase1_completion_results.json).

```powershell
python -m venv --system-site-packages "$env:TEMP/med03-phase1-venv"
$py = "$env:TEMP/med03-phase1-venv/Scripts/python.exe"
& $py -m pip install -r ml/requirements-dev.txt
& $py -B ml/scripts/fetch_param_validation.py
$env:PYTHONPATH = "$pwd/ml/tests;$pwd/ml;$pwd"
$env:MED03_NO_TRAIN = '1'
& $py -B -m pytest --import-mode=importlib -q -ra
& $py -B contracts/python/validate.py
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -m ml.signatures.step2_independent_audit replay --output "$env:TEMP/sbs-spectra.json"
python -B -m ml.signatures.step2_independent_audit held-out --output "$env:TEMP/sbs-vcf.json"
python -B -m ml.signatures.phase1_sbs_validation "$env:TEMP/sbs-real.json" --maf "$env:TEMP/pcawg-maf.prefix"
python -B -m ml.signatures.phase1_id_validation synthetic --reference ml/tmp/id.txt --sigprofiler "$env:TEMP/sigprofiler.py" --output "$env:TEMP/id-synth.json"
python -B -m ml.signatures.phase1_id_validation real --reference ml/tmp/id.txt --sigprofiler "$env:TEMP/sigprofiler.py" --maf "$env:TEMP/pcawg-maf.prefix" --published-id "$env:TEMP/pcawg-id.prefix" --output "$env:TEMP/id-real.json"
Remove-Item Env:OPENBLAS_NUM_THREADS,Env:OMP_NUM_THREADS -ErrorAction SilentlyContinue
foreach ($section in 'signatures', 'panel', 'pathways') {
    python -B -m ml.profiling.benchmark $section "$env:TEMP/phase1-$section.json"
}
```
