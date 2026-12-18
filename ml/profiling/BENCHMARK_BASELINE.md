# MED-03 • Baseline freeze and cache profiling

**Repeated verification and parsing dominated explanation latency.** Median explanation fell from 1,469.5 to 95.7 ms. The first Reactome load still took 1,414.8 ms. These measurements apply to persistent Python processes. One-shot CLI invocations cannot reuse a prior process's cache.

## Freeze and audit

[Baseline manifest](baseline.json) records original commit fa57edd9c0e721bc94d769abafa62f480a724707, file and resource fingerprints, dependency versions, test commands and prior evaluation metrics. The LF-normalized UTF-8 manifest SHA-256 is `80e9486636da4d6fca25977e371d377f510b0375b7d2554b65b23d2baa07a149`. The regression test pins this snapshot. Preserve it and create a new version for future freezes. Local source file hashes describe the original checkout, including line endings.

The [0.1.0 panel](../prediction/panel-0.1.0.json) is directly loadable JSON. The original canonical SHA-256, feature order, coefficients, intercept −3.908411491471088 and threshold 0.09886439545758183 matched the stored Phase 3 fit. The existing replay test normally trains. Its explicit MED03_NO_TRAIN=1 branch uses the persisted fit, checks split IDs and hashes, recomputes validation diagnostics and checks probabilities for all 1,898 records against the saved dot product within 1e−14. The default training-based branch remains available and was not executed. A separate test prohibits LogisticRegression.fit during direct inference. No METABRIC retraining, scientific parameter changes or changes to shared contracts.

Historical results are preserved from the [signature](../signatures/VALIDATION.md), [PCAWG](../signatures/REAL_DATA_VALIDATION.md), [pathway](../pathways/PHASE2_VALIDATION.md), [prediction](../prediction/EVALUATION.md), [calibration](../prediction/INFERENCE_VALIDATION.md) and [explanation](../prediction/PHASE4_VALIDATION.md) reports. This is a performance experiment, not a new validation cohort. No patient files or large references are included.

## Results

[Machine-readable results](performance.json) include all input sizes, median, p95, p99, first calls, memory, output hashes, software and intermediate trials. Latencies are **median / p95 / p99 in ms**. Speedup is baseline median divided by final median. Memory is peak traced Python allocation in decimal MB on a separate invocation, including output.

| Workload | n | Before | After | Speedup | Peak MB |
|---|---:|---:|---:|---:|---:|
| coldModel | 100 | 2.150 / 3.020 / 4.306 | 1.102 / 2.079 / 3.268 | 1.95x | 0.081 to 0.044 |
| model | 100 | 2.125 / 2.691 / 3.040 | 1.049 / 1.397 / 1.525 | 2.03x | 0.081 to 0.034 |
| predictPreloaded | 100 | 1.976 / 3.279 / 5.030 | 2.006 / 2.690 / 4.018 | 0.99x | 0.017 to 0.017 |
| predict | 100 | 4.590 / 5.431 / 5.676 | 3.585 / 4.397 / 4.945 | 1.28x | 0.081 to 0.039 |
| counterfactual | 100 | 6.460 / 7.840 / 9.050 | 4.207 / 5.265 / 6.382 | 1.54x | 0.124 to 0.079 |
| GRCh37 | 100 | 10.904 / 12.553 / 13.451 | 1.649 / 1.997 / 2.233 | 6.61x | 1.657 to 0.202 |
| GRCh38 | 100 | 13.788 / 17.971 / 19.979 | 1.640 / 2.174 / 2.821 | 8.41x | 2.036 to 0.256 |
| nnls | 100 | 1.607 / 2.337 / 2.586 | 1.687 / 2.504 / 2.699 | 0.95x | 0.027 to 0.027 |
| sbs100 | 40 | 5.902 / 6.835 / 8.368 | 6.223 / 7.394 / 8.243 | 0.95x | 0.053 to 0.053 |
| sbs1000 | 40 | 34.584 / 39.050 / 39.660 | 38.609 / 53.268 / 58.550 | 0.90x | 0.350 to 0.350 |
| reference | 24 | 1351.766 / 1489.384 / 1558.389 | 63.949 / 79.259 / 210.870 | 21.14x | 21.485 to 8.914 |
| explain | 24 | 1469.524 / 1693.943 / 1775.603 | 95.734 / 227.551 / 261.870 | 15.35x | 21.536 to 9.199 |
| ora7 | 40 | 94.045 / 125.109 / 268.345 | 84.746 / 108.725 / 267.971 | 1.11x | 1.805 to 1.805 |
| ora50 | 40 | 119.499 / 143.318 / 294.123 | 119.469 / 291.150 / 305.451 | 1.00x | 1.821 to 1.821 |
| ora250 | 40 | 161.686 / 332.285 / 341.360 | 160.482 / 188.912 / 394.660 | 1.01x | 1.867 to 1.867 |

All 15 workloads matched by SHA-256 of the full sorted JSON representation, including ordered arrays and normalized set order. This compares identical local inputs and reference retrieval metadata. A fresh reference download can change provenance timestamps. Unmodified controls were variable. In particular, the 1,000-SNV median rose by about 12%. No speedup is claimed for preloaded prediction, ORA computation, NNLS or SBS96 processing.

## Measurement protocol

* Windows build 26300, Intel64 family 6 model 186, 12 logical CPUs, 16.9 GB RAM, Python 3.11.9. Each section ran in its own process. Timings use perf_counter_ns with one first invocation outside the percentile sample and linear percentiles over n sequential calls. Imports, CLI startup, result fingerprinting, disk output and network downloads are outside timing. There was no CPU pinning or background-load control. Small samples, particularly n=24, make p99 exploratory.
* Cold model trials reset the application cache before each timed call. The first invocation follows imports. The OS page cache was not flushed. A separate load-only trial uses the 10,162-byte file. Preloaded prediction supplies a previously verified model to the original prediction function without disk loading. Normal prediction includes loading and contract checks. Prediction, counterfactual (budget 3) and explanation used an artificial 2,196-byte, 168-indicator input with TP53 and PIK3CA set to 1.
* Reactome 92 and HGNC 2026-12-01 total 17,341,728 bytes. Reference timings include checksum validation and creating caller-owned values. Explanation includes annotations. ORA runs reuse the loaded reference with the DNA-repair seven and seed-42 sets of 50 and 250 distinct annotated genes. No query or patient results are cached.
* COSMIC v3.6 GRCh37 and GRCh38 measure validated 96 × 101 matrix reads. NNLS uses an already loaded GRCh38 matrix with 1,000 seeded multinomial counts from equal SBS1/2/3 weights. The SBS96 test uses 100 or 1,000 prevalidated SNVs and a 5,019-byte artificial indexed FASTA, with the chromosome-length check scoped to that fixture as in Phase 1 tests. No VCF parsing or real-genome throughput is implied. PCAWG FASTA validation remains incomplete.
* Process RSS snapshots from psutil include imports, retained caches and allocator state. They are not isolated peaks. Tracemalloc excludes prior retained memory and may miss native allocations. The final reference section ended near 206.9 MB RSS versus 204.1 MB before and 223.9 MB in the intermediate trial.

## Optimizations and limits

* **Panel.** Cache one validated byte string by exact file content and expected digest. Return freshly decoded containers on each call. Initial canonical validation caching improved warm load to 1.008 ms but raised cold load to 2.482 ms. A direct SHA-256 check for already canonical bytes restored fast cold loading, with the original canonicalization fallback for formatting differences.
* **COSMIC.** Two slots keyed by verified bytes, version, build and digest. Each load still reads and verifies data. Private matrices are read-only and callers receive independent copies, ID lists and metadata.
* **Pathways.** The first trial keyed parsed data by full bytes. Median load was 108.8 ms, explanation 125.1 ms and peak traced loading 26.3 MB. The retained implementation streams SHA-256 on every call and keys one immutable mapping by directory, versions and digests. On a miss it verifies the actual parse buffers again. The raw files are not retained. Each caller gets independent sets and metadata. No file modification-time heuristic is used. New release pins require a process restart. Existing pinned contents that change are rejected.

Measurements compare the affected sections at each stage. The after rows are the final trial per section. The final panel cold-path improvement was measured separately from the pathway trials. Reusable loaders improved their targeted medians. Algorithms, decision thresholds and assay exclusions were untouched.

## Reproduce

Use the pinned dependencies in baseline.json, including psutil 7.2.2. Restore the original local Phase 3 evaluation and split fixtures for the regression replay. The baseline repository commit supplies the original modules. For timing a clean baseline, use a separate checkout of that commit with the same profiling harness and identical verified resources. Use distinct new output names for each run. The combine script documents the recorded trial names and refuses changed output hashes or environment mismatches.

```powershell
python -m pip install psutil==7.2.2
$env:MED03_NO_TRAIN='1'
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests ml/profiling/test_cache.py
python -m ruff check --no-cache ml/pathways ml/prediction ml/profiling
python -m ruff format --check --no-cache ml/pathways ml/prediction ml/profiling
python -m ruff check --no-cache ml/signatures --statistics
python -m ruff format --check --no-cache ml/signatures
New-Item -Force -ItemType Directory ml/profiling/tmp
foreach ($section in 'panel','signatures','pathways') {
    python -B -m ml.profiling.benchmark $section "ml/profiling/tmp/$section-replay.json"
}
```

**Verification:** 85 existing tests passed in no-training mode. Final combined run passed 90 tests in 31.26 s. Five new cases check the freeze, direct scoring, independent mutable outputs, both COSMIC builds, invalid pins and content tampering even with preserved timestamps. No new Ruff issues. Phase 1 still has 22 C408, three I001 and two SIM905 findings, and 13 files flagged for formatting. The other 28 Python files passed lint and formatting.
