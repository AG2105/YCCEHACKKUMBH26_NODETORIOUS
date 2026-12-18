# MED-03 independent validation of Phase 1 Step 2

**Decision: ACCEPT WITH LIMITATIONS.** Accept forward selection as an optional SBS96 fitter. On 180 newly generated GRCh37 VCFs, it achieved mean ground-truth exposure cosine **0.9502** (95% CI **0.9366–0.9631**), versus **0.8875** for frozen NNLS and **0.8964** for frozen sparse fitting. **157/180** VCFs reached 0.90. At 100 SNVs with five generating signatures, only **5/20** reached 0.90 and the mean was **0.7271**. The team's original 180-sample comparison used directly sampled SBS96 spectra. The VCF results below come from this independent audit. The 0.90 mean is supported for this held-out design and remains unverified as an official competition acceptance criterion.

## Reviewed revisions and files

- Frozen baseline `fa57edd9c0e721bc94d769abafa62f480a724707`, as pinned by [the freeze](../profiling/baseline.json#L2). Reviewed HEAD `a921fe48c38d91fc86b0059c1407412210aeaaa0`, stash `3e24f5f1bb4e245338808bbaaa1268f285bebc5e`, the staged diff against HEAD and the untracked audit inputs. The intermediate signature history touched `35bb88bd9267f0ee0970c42ebb32e90d6981f177` and `c6fe4965ca36634c67401adabe5cc35646dd0209`. No dedicated Step 2 tag identifies a narrower commit range. The [evaluation JSON](step2_independent_evaluation.json) records the reviewed source hashes and exact file inventories.
- `a921fe4` introduced forward fitting in `ml/signatures/decomposition.py`, plus its CLI/benchmark switches in `cli.py` and `benchmark.py`. Evidence files and tools are `recovery_audit.py`, `historical_audit.py`, `pcawg_download.py`, `docs/SIGNATURE_RECOVERY.json`, and `EVAL_REPORT.md`. `ml/app/services/signature_adapter.py` wires the fitter into the service. The same commit also touches ID83 and unrelated cohort evaluation in `ml/app/engines/signatures/indel.py`, `ml/evaluation/{id83,outcomes,validate_public_data}.py`, `ml/tests/{test_extended_validation,test_public_validation,test_scientific_adapters,test_signatures}.py`, `backend/tests/clonalPipeline.test.js`, and `docs/EXTENDED_VALIDATION.md` and `docs/PARAM_PUBLIC_DATA_VALIDATION.json`. These co-delivered analyses do not enter the SBS96 replay.
- The cumulative tracked signature diff also touches `cosmic_loader.py`, `input_parser.py`, `pcawg.py`, `sbs96.py`, `schemas.py`, and `tests/{test_engine,test_pcawg,test_validation}.py`. Committed changes in these files are largely syntax/formatting and report/export wiring. The current staged signature changes add a two-entry COSMIC parse cache with caller-owned copies, assembly-aware VCF header and MAF parsing, `Start_position` support, and a conflicting-chromosome-1-alias guard. The untracked `hs37d5.py`, `real_vcf.py`, `real_vcf_inventory.json`, `real_vcf_validation.json`, `REAL_VCF_VALIDATION.md`, and `tests/test_real_vcf.py` cover public specimen preprocessing. The staged pathway/predictor cache changes and untracked `ml/profiling/` freeze were already present. This audit added only the report, runner and evaluation JSON.
- The backend synthetic QA generator in `c651394c934e35dfe7741614e96020d9446f72a2` changes `ingestion.routes.js`, `qa/syntheticGenerator.js`, and `backend/tests/syntheticQaGenerator.test.js`. The generator uses eight repeated templates, fixed position strides, seeded read depths and optional fault injection. It has no FASTA/COSMIC input. A 500-row `valid` GRCh37 VCF generated with the default seed yielded 121 accepted SNVs and 379 REF mismatches against the audited FASTA. It is suitable as an ingestion fixture and fails as a COSMIC recovery generator. [QA generator, lines 1–34](../../backend/src/modules/ingestion/qa/syntheticGenerator.js#L1)

## Algorithms and benchmark protocols

| Fitter | Reviewed algorithm |
|---|---|
| Frozen NNLS | Fit all 101 nonnegative coefficients by least squares and normalize to proportions. |
| Frozen sparse05 | Run NNLS, retain normalized initial weights at or above 0.05 and always retain the largest. Refit once by NNLS. |
| Current forward | Start with the best full-catalogue single column by multinomial log likelihood on occupied channels. For each addition, try weights `[.01, .03, .07, .15, .3, .5, .75]`, EM-refit the best grid candidate for up to 100 iterations with `1e-7` convergence and `1e-15` probability floor, then accept a gain strictly greater than `0.5 × log(max(N, 2))`. Multiply final proportions by `N`. Selection is greedy and has no deletion or swap step. NNLS remains the CLI and service default. |

The original 180 cases use GRCh38, seed 42, an eight-signature generator pool and Dirichlet(1) proportions. Each case draws an SBS96 multinomial directly. The saved `benchmark.json` is tracked and the complete per-sample NNLS records matched the replay exactly. Frozen and current NNLS/sparse records each matched exactly. NNLS, sparse and forward received identical observations and used the same full 101-column basis. The three extra reported seeds, 731, 2026 and 9901, reuse that generator. [Fitting code, lines 15–81](decomposition.py#L15) [Spectrum benchmark, lines 31–56](benchmark.py#L31) [Service method selection, line 60](../app/services/signature_adapter.py#L60)

The independent audit froze the implementation and used a new seed, `4285913713`, with independent RNG streams for mixture draws, placement and reference windows. Each mutation-count/signature-count cell contains 10 full-catalogue random mixtures and 10 difficult cases. In the difficult arm, a single-source case uses an anchor whose nearest other signature has profile cosine at least 0.90. Multi-source cases use the anchor plus its nearest neighbours. The observed maximum pair cosine in every difficult multi-source case was at least 0.9072. Both arms use Dirichlet(1) weights. No fitted results were used to select mixtures or change the fitter.

The runner sampled 128 distinct windows of 262,144 bases on chromosome 1 of the indexed GRCh37 hs37d5 FASTA. It drew intended channels from the COSMIC mixture, then assigned each draw a real matching trinucleotide and alternate base in either strand orientation. Ambiguous contexts were ineligible. Sites were unique and non-adjacent within each VCF, with reuse across independent VCFs allowed. Available positions for individual oriented trinucleotides ranged from 68,921 to 1,152,174. Placement preserved the drawn channel totals despite unequal context abundance. This is conditional sampling to test a known SBS96 mixture. Clinical sequencing artifacts and genome-wide mutation opportunity are outside this design. [Reference contexts, line 264](step2_independent_audit.py#L264) [Held-out design and assertions, line 353](step2_independent_audit.py#L353)

Every file passed through production `records()` and `profile()` before decomposition. All **666,000** requested variants were accepted, including **332,290** purine-oriented REF alleles. There were zero rejected or non-SBS records. Every sample matched all 96 intended bin counts, and every accepted row matched the independent generator's intended channel. Mean cosine between the generating expected spectrum and sampled counts was 0.9053, 0.9887 and 0.9992 at 100, 1,000 and 10,000 SNVs. The held-out VCFs use simple, single-ALT SNVs. Separate parser tests exercise multiallelic records and invalid inputs. [Parser, lines 67–153](input_parser.py#L67) [FASTA and SBS96 counter, lines 7–62](sbs96.py#L7)

## Exposure recovery

Cosine compares the true probability weights used to generate each mixture with fitted weights aligned by exact signature ID across all 101 columns. Reconstruction cosine compares the observed and fitted 96-bin spectra. Every generated sample remains in its group and overall mean, including exact zeros. The runner records undefined exposure cosines separately and would score them as zero. No undefined scores occurred. Each cell has 20 samples. Intervals are percentile 95% CIs from 10,000 bootstrap draws with seed `392617`, holding the design strata fixed. Paired deltas use the same resampled specimens for each method. These intervals describe the sampled design and do not include catalogue or reference-model uncertainty.

### Original spectra and held-out VCFs

Each entry gives mean exposure cosine and the percentage of cases at or above 0.90. The JSON contains median, minimum, sample SD, 95% CI, reconstruction cosine, false-positive exposure, precision, recall, and zero counts for **all methods and strata**, including mutation-count groups and individual outputs.

| SNVs | Sources | Original NNLS | Original sparse05 | Original forward | Held-out NNLS | Held-out sparse05 | Held-out forward |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 1 | 0.7922 / 70% | 0.7813 / 65% | 0.9974 / 100% | 0.9465 / 90% | 0.9578 / 90% | 0.9978 / 100% |
| 100 | 3 | 0.6291 / 20% | 0.6200 / 30% | 0.8661 / 65% | 0.6680 / 40% | 0.6708 / 40% | 0.8735 / 65% |
| 100 | 5 | 0.5428 / 10% | 0.5152 / 15% | 0.4888 / 15% | 0.5303 / 5% | 0.5414 / 15% | 0.7271 / 25% |
| 1,000 | 1 | 0.9956 / 100% | 0.9993 / 100% | 0.9997 / 100% | 0.9957 / 100% | 0.9979 / 100% | 1.0000 / 100% |
| 1,000 | 3 | 0.9196 / 80% | 0.9383 / 85% | 0.9386 / 85% | 0.9456 / 85% | 0.9731 / 95% | 0.9927 / 100% |
| 1,000 | 5 | 0.9013 / 65% | 0.9173 / 75% | 0.9233 / 60% | 0.9138 / 80% | 0.9347 / 85% | 0.9653 / 95% |
| 10,000 | 1 | 0.9995 / 100% | 1.0000 / 100% | 1.0000 / 100% | 0.9996 / 100% | 1.0000 / 100% | 1.0000 / 100% |
| 10,000 | 3 | 0.9928 / 100% | 0.9979 / 100% | 0.9991 / 100% | 0.9937 / 100% | 0.9963 / 100% | 0.9992 / 100% |
| 10,000 | 5 | 0.9819 / 100% | 0.9887 / 100% | 0.9986 / 100% | 0.9941 / 100% | 0.9955 / 100% | 0.9960 / 100% |
| All | All | 0.8616 / 71.67% | 0.8620 / 74.44% | 0.9124 / 80.56% | 0.8875 / 77.78% | 0.8964 / 80.56% | 0.9502 / 87.22% |

### Held-out distribution and signature identification

An exposure of at least 0.05 counts as a positive call. Every positive generating weight counts toward recall. False-positive exposure sums all weight assigned to absent signatures, including fractions below 0.05. Precision is zero for a sample with no calls. The following are sample-level macro averages where applicable.

| Method | Median | Minimum | SD | Mean 95% CI | Reconstruction | False-positive exposure | Precision | Recall | Zeros |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|
| NNLS | 0.9871 | 0.0000 | 0.2297 | 0.8644–0.9098 | 0.9788 | 0.2440 | 0.7229 | 0.7952 | 5 |
| Sparse05 | 0.9922 | 0.0000 | 0.2334 | 0.8726–0.9197 | 0.9741 | 0.1415 | 0.7362 | 0.7874 | 7 |
| Forward | 0.9990 | 0.2181 | 0.1270 | 0.9366–0.9631 | 0.9682 | 0.0488 | 0.9035 | 0.8041 | 0 |

| Forward subset | n | Mean | Mean 95% CI | Fraction ≥0.90 | Reconstruction | False-positive exposure | Precision | Recall |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| 100 SNVs | 60 | 0.8661 | 0.8257–0.9047 | 63.33% | 0.9157 | 0.1204 | 0.7575 | 0.6744 |
| 1,000 SNVs | 60 | 0.9860 | 0.9816–0.9902 | 98.33% | 0.9896 | 0.0181 | 0.9628 | 0.8422 |
| 10,000 SNVs | 60 | 0.9984 | 0.9975–0.9993 | 100.00% | 0.9992 | 0.0079 | 0.9903 | 0.8956 |
| Difficult | 90 | 0.9434 | 0.9232–0.9614 | 84.44% | 0.9685 | 0.0347 | 0.9096 | 0.7763 |
| Full-catalogue random | 90 | 0.9569 | 0.9373–0.9743 | 90.00% | 0.9679 | 0.0628 | 0.8974 | 0.8319 |

The paired forward improvement was **+0.0627** over frozen NNLS (95% CI 0.0414–0.0845) and **+0.0538** over frozen sparse05 (0.0331–0.0756). On the original spectra these gains were +0.0508 (0.0269–0.0770) and +0.0504 (0.0254–0.0777). The original forward mean CI included 0.90 (0.8910–0.9321). Forward did worse than both baselines in the original 100-SNV/five-source cell by mean cosine. Across the three extra reported seeds the forward mean reproduced at 0.9179, with 83.52% reaching 0.90; seed 9901 alone averaged 0.8993. Across the original 180, NNLS, sparse05 and forward had 3, 3 and 1 exact zero scores respectively. The higher exposure recovery came with lower mean reconstruction cosine on both paired datasets.

### Public specimen evidence

The documented [PCAWG replay](recovery_audit.py#L11) reproduced [the saved aggregate](../../docs/SIGNATURE_RECOVERY.json) exactly. For 2,780 matched published spectra, forward increased mean exact-label agreement with published activities from 0.3407 to **0.4456**, and reconstruction decreased from 0.9923 to **0.9853**. This comparison uses historical activity estimates and partial catalogue label overlap. Counts with mismatched published totals and empty samples are explicitly skipped in that code; the reproduced matched set reported zero such skips. The repository's separate ten-VCF [report](REAL_VCF_VALIDATION.md#L11) records 0.999816 raw SBS96 channel agreement, 10/10 exact after an adjacent-call diagnostic, and 0.2960 exact-label NNLS activity agreement. The adjacency procedure is a post hoc concordance check. Proximity alone cannot establish that two adjacent SNVs are one event. Neither public comparison supplies known generating exposures.

## Findings and severity

| Status | Severity | Finding and evidence |
|---|---|---|
| PASS | High | **Fair paired inputs.** The original 180 inputs and outputs were preserved. The in-repo benchmark passes only the counts, pinned reference and method flag to `fit`; the held-out run used the same parser counts for all three methods. No sample-ID branches, truth-based candidate pruning, lookup answers or oracle inputs were found in the reviewed fitter and entry points. [benchmark.py:41](benchmark.py#L41) [decomposition.py:56](decomposition.py#L56) [cli.py:13](cli.py#L13) |
| FAIL | High | **Team VCF benchmark claim.** The shipped benchmark never enters the parser or FASTA path. The backend QA fixture cannot supply a compatible reference or known COSMIC mixture, and the 500-row replay demonstrated invalid REF values even in `valid` mode. [benchmark.py:41](benchmark.py#L41) [syntheticGenerator.js:20](../../backend/src/modules/ingestion/qa/syntheticGenerator.js#L20) |
| PASS | High | **Independent VCF and catalogue verification.** Both assemblies used their own COSMIC v3.6 SHA-256 pins. The loader checks unique SBS IDs, all 96 rows, finite nonnegative values and normalized columns. The GRCh37 FASTA SHA-256 matched the recorded hs37d5 fingerprint. Production applies one-based POS conversion, checks REF and bounds, and reverse-complements purine REF contexts. The synthetic run verified counts and orientation for all rows. [manifest.json:2](../../reference/signatures/manifest.json#L2) [cosmic_loader.py:18](cosmic_loader.py#L18) [sbs96.py:30](sbs96.py#L30) |
| FAIL | High | **Uniform ≥0.90 claim.** Low-count mixtures fail, with the weakest held-out cell at 0.7271 and its upper 95% bound at 0.8218. The mean target is supported only for the tested aggregate. Exact-label public activity agreement remains 0.4456 with the optional fitter. [Evaluation JSON](step2_independent_evaluation.json) |
| NEEDS REVIEW | High | **Historical tuning provenance.** The fixed-parameter fitter and original synthetic replay provide no execution path that reads published patient activities at fit time. The same introducing commit publishes PCAWG and synthetic evaluations. No pre-evaluation parameter lock, tuning log or independent patient split was found. Therefore earlier use of the reported cases during parameter development is unverified. The new VCF cohort was generated after choosing the existing estimator and freezing the audit design. [recovery_audit.py:11](recovery_audit.py#L11) [decomposition.py:15](decomposition.py#L15) |
| NEEDS REVIEW | Medium | **Parser assumptions.** The parser splits ALT alleles, the counter rejects repeated `(contig, POS, REF, ALT)` identities after contig resolution, and distinct valid alleles at one locus count separately. SBS96 therefore counts accepted alleles, not VCF lines. Multi-base alleles are excluded from SBS and tracked. The VCF parser does not enforce `FILTER`, sample genotypes or the presence of a `#CHROM` header, and counts adjacent one-base calls separately. This path assumes prefiltered single-sample WGS calls. The chromosome-1 length check alone cannot authenticate an arbitrary entire reference. [input_parser.py:67](input_parser.py#L67) [input_parser.py:134](input_parser.py#L134) [sbs96.py:20](sbs96.py#L20) |
| FAIL | Medium | **FASTA index reuse can give stale metadata.** The targeted suite twice failed the second half of `test_maf_assembly_and_column_edges`, which rewrites the same FASTA after building an index. Forcing equal FASTA/index modification timestamps independently reproduced the stale `chr1` alias; a fresh filename succeeded. The root run passed this test once under different timing. The held-out audit used a fixed indexed FASTA and checked both file hashes. [test_real_vcf.py:83](tests/test_real_vcf.py#L83) [sbs96.py:20](sbs96.py#L20) |
| PASS | Medium | **Regression fingerprints and boundary checks.** The five signature workload outputs matched the frozen profiler hashes. The frozen panel artifact retained SHA-256 `3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d`; the no-training pathway, prediction and cache subset passed 41 tests. Canonical contract validation passed 28 schemas and 66 fixtures. WES was refused. Zero SNVs yielded zero exposures, null reconstruction cosine and a warning. One SNV produced deterministic output, a low-count warning and reconstruction cosine 0.6040. [Frozen replay test, line 107](../prediction/tests/test_inference.py#L107) [Cache regressions, line 25](../profiling/test_cache.py#L25) |
| BLOCKED | Medium | **Full test suite.** Repository pytest collected 98 passing tests and one `ml/tests` collection error because `pydantic_settings` was unavailable. The focused signature/pathway/prediction/profiling run twice returned 97 passed and the index failure above. Backend Vitest and frontend Playwright did not start because their Node dependencies were absent. [ML API requirements, line 4](../requirements-api.txt#L4) |
| BLOCKED | High | **Official requirement and acceptance rule.** The 0.90 exposure threshold was supplied in the request and matches the repository report. No original MED-03 problem statement was available in the checkout or identified in a public search. Whether the official rule uses a mean, a per-case threshold, an overall pass fraction or particular mixture cohorts remains unverified. [Evaluation report, lines 6–36](../../EVAL_REPORT.md#L6) |

## Performance and reproducibility

Fresh paired profiling on the same machine reran the frozen signature workload with the frozen imports and the current workload using the identical harness. Profiling used the recorded unset BLAS thread environment, 100 fit/load calls and 40 SBS96 calls. Below are median and p95 milliseconds and peak traced Python allocation. Native allocation peaks and service latency were outside the measurement. Absolute timings from the old saved trial varied despite matching hardware and software, so comparisons use the fresh paired run.

| Workload | Frozen median / p95 ms | Current median / p95 ms | Frozen → current peak bytes |
|---|---:|---:|---:|
| COSMIC GRCh37 | 5.849 / 6.896 | 0.461 / 0.716 | 1,657,433 → 201,970 |
| COSMIC GRCh38 | 7.113 / 9.856 | 0.611 / 0.801 | 2,036,392 → 256,107 |
| NNLS, 1,000 SNVs | 0.779 / 1.466 | 0.689 / 1.236 | 27,253 → 22,581 |
| SBS96, 100 validated rows | 2.279 / 3.811 | 2.026 / 2.885 | 52,933 → 53,000 |
| SBS96, 1,000 validated rows | 13.327 / 21.792 | 13.099 / 17.598 | 349,177 → 349,244 |
| Sparse05, same 1,000-SNV fit input | — | 0.708 / 1.384 | 23,138 current |
| Forward, same 1,000-SNV fit input | — | 9.454 / 11.923 | 1,698,248 current |

Forward took about **13.7×** current NNLS median time and **75×** its traced peak memory for that fit. Its absolute latency was below 12 ms at p95 on that workload. Held-out median parser plus FASTA/SBS96 times were 0.026 s, 0.075 s and 0.401 s at 100, 1,000 and 10,000 SNVs. Those are different workloads from the synthetic profiling fixture and include file parsing.

Recorded machine: Windows build 26300, Intel64 family 6 model 186, 12 logical CPUs, 16.9 GB RAM, Python 3.11.9, NumPy 2.3.5, SciPy 1.17.1, pyfaidx 0.9.4, pytest 9.1.1 and psutil 7.2.2. The original/extra-seed CLI replay took 48.8 s and the initial held-out run took 47.3 s, each with `OPENBLAS_NUM_THREADS=1` and `OMP_NUM_THREADS=1`. Per-sample VCF hashes and timing values are in the JSON. The ordered VCF-hash manifest SHA-256 was `8689e239385ef7b9c247863ab04c7cec31fa43fddc2108dcbfb73136513edf18`. The FASTA SHA-256 was `65add55817fc9a5de8221caf36e84bf8670f94bef9cff7889093692b271a765d`. A second held-out run reproduced all 180 VCF hashes, counts and fit results exactly. The runner verifies the spectrum inputs and scores in the replay, reads the held-out VCFs from a temporary directory and omits the large reference and regenerated VCFs from Git.

Run from the repository root in PowerShell with both pinned COSMIC files and `genome.fa`/`.fai` in the documented locations. Use fresh output names.

```powershell
git diff --name-status fa57edd HEAD -- ml/signatures ml/profiling reference/signatures
git diff HEAD -- ml/signatures ml/profiling
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -m ml.signatures.step2_independent_audit replay --output "$env:TEMP/med03-spectrum.json"
python -B -m ml.signatures.step2_independent_audit held-out --output "$env:TEMP/med03-held-out.json"
python -B -m ml.signatures.recovery_audit
Remove-Item Env:OPENBLAS_NUM_THREADS,Env:OMP_NUM_THREADS,Env:MKL_NUM_THREADS -ErrorAction SilentlyContinue
python -B -m ml.signatures.step2_independent_audit profile-frozen --output "$env:TEMP/med03-profile-frozen.json"
python -B -m ml.signatures.step2_independent_audit profile-current --output "$env:TEMP/med03-profile-current.json"
$env:MED03_NO_TRAIN = '1'
python -B -m pytest --continue-on-collection-errors -q
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests ml/profiling/test_cache.py
python -B contracts/python/validate.py
```

The paired fits establish an improvement over both frozen methods when candidate sets, data and evaluation are fixed. Acceptance covers the optional SBS96 fitter and this audit's synthetic design. The team benchmark's end-to-end claim, low-count reliability, production latency, and independent clinical exposure validation remain open. The catalogue version and resource release are documented by the [COSMIC Mutational Signatures catalogue](https://cancer.sanger.ac.uk/signatures/).
