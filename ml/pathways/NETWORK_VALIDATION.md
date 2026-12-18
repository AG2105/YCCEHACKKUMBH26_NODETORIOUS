# MED-03 network-aware pathway validation

Implemented a separate deterministic sparse scorer and preserved Reactome 92/HGNC ORA. The verified experiment uses the official STRING 12.0 human **204-gene functional association subgraph**. The full human STRING bulk network is **BLOCKED** in this environment. Repeated downloads of the 83,164,437-byte links and 19,777,800-byte aliases timed out or reset. A verified range attempt still lacked portions of both archives. Bulk SHA-256 values are explicitly unpinned. The loader rejects incomplete bulk inputs. The pinned panel snapshot is the reproducible fallback and does not support genome-wide claims. [Manifest](string_reference.json) · [Official STRING downloads](https://version-12-0.string-db.org/cgi/download?species_text=Homo+sapiens)

The fallback queries the public METABRIC assay panel plus fixed biological development-control genes, with no added neighbors. Exact STRING preferred names had to match approved HGNC symbols. All 204 returned mappings passed. The acquisition retained 2,266, 874 and 429 undirected edges at scores 400, 700 and 900, respectively. There were zero ambiguous mappings, unmapped edges, duplicate edges or self-loops in this snapshot. The bulk parser supports HGNC IDs and exact approved HGNC symbols, rejects ambiguities, removes gene-level self-loops and retains the maximum score for repeated undirected gene edges. Cached CSR shares immutable bytes and fresh CSR headers, and cache identity includes checksums, threshold and weighting. Panel graphs are induced subgraphs, so their degrees and disconnected components differ from genome-wide values. STRING confidence represents functional association. It does not establish binding, causality, loss of function or a treatment effect. [STRING score documentation](https://version-12-0.string-db.org/help/faq/)

## Scoring and comparison

The seed is uniform over distinct mutation genes. At each step, the walk returns to the seed with probability `r`; otherwise it follows outgoing edges proportional to confidence. Isolates retain their own mass. The walk tracks a contraction error bound and handles genes absent from the graph without transferring their mass to unrelated nodes. The output keeps mutation IDs and annotations separate from the walk's influence. For comparable pathway sizes, the primary score uses `(propagated mass − uniform-network-seed expected mass) / full Reactome membership size`. The uniform seed is propagated on the same graph and scaled to the patient's on-graph seed mass. Raw mass and simple mean are also recorded. These quantities have no p-value interpretation. Enrichment retains its original hypergeometric/BH results. [RWR context](https://doi.org/10.1038/nmeth.2651)

**Development controls.** Ranks are tie-averaged among eligible Reactome rows, lower is better. The panels intentionally contain known pathway members, so this compares prioritization rather than predictive accuracy. The graph query included these genes and cannot be used as external validation.

| Control | ORA | Direct burden | Unweighted walk | Weighted walk, excess mean | Weighted raw mass |
|---|---:|---:|---:|---:|---:|
| Homologous recombination | 13 | 9.5 | 22 | 22 | 6 |
| Nucleotide excision repair | 3 | 2.5 | 13 | 13 | 3 |
| Cell cycle | 17 | 5.5 | 127 | 126 | 1 |
| Glycolysis | 1 | 2.5 | 5 | 5 | 3 |

The primary diffusion score underperformed ORA on all four targets. Raw mass favored broader pathways, with pathway-size Spearman 0.470–0.479 versus 0.343–0.361 for simple mean and −0.296 to −0.135 for excess mean. The correction can favor smaller or less-covered pathways. It does not remove hub effects, for example BRIP1 propagation on reached nodes still had degree Spearman 0.840. Confidence weighting barely moved the four target ranks at threshold 700. Across thresholds 400/700/900 and restarts 0.15/0.35/0.60 varied one at a time, the cell-cycle rank ranged from 95 to 158. Over all four controls, the minimum ranking Spearman was 0.773 and minimum tie-inclusive top-50 Jaccard was 0.471 against the primary configuration.

**Degree-matched sampling.** Each control had 24 random seed lists matched by count and base-two degree bins within annotated graph genes, excluding its original seeds. Primary diffusion ranked the prespecified targets in the top 100 for 1/96 lists versus 8/96 for ORA, 18/96 for direct burden and 36/96 for raw mass. ORA reported at least one q ≤0.05 in 57/96 lists. These samples draw from a small cancer-enriched subgraph rather than the background assumed by the ORA p-values, so that fraction is not empirical FDR. Nested Reactome gene sets further limit interpretation. Independent toy/linear-solve tests verify disconnected components, determinism, mass conservation and provenance.

**Rare genes.** Among the prespecified HR candidates, BRIP1 was the only assayed gene with nonzero observed prevalence at or below 1% (24/2,509 sequenced samples in the pinned export). Its target rank was 22 by weighted diffusion versus 17 by ORA, with no ORA discovery. This does not show improved rare-event prioritization. A disconnected component receives zero propagated mass from outside it, and the toy graph verifies a reachable no-overlap pathway can get mass from seeds elsewhere in its component.

**Public METABRIC profiles.** We scored 12 reproducibly sampled TP53-altered and 12 PIK3CA-altered profiles excluding the other driver, with at least three accepted panel genes. The original panel and mutation pins were verified. We used the existing consequence inclusion list and the assay panel as the explicit ORA universe. Biological target associations were prespecified for a descriptive check, with no pathway-activity labels. The observed median ORA/weighted ranks were **110.5/172.5** for Cell Cycle Checkpoints in the TP53 group and **175.5/212.5** for PI3K/AKT Signaling in Cancer in the PIK3CA group. When the named driver was masked, medians were **565.75/522.5** and **591.75/776.0**, respectively. The weaker diffusion result for masked PI3K and the modest improvement for masked TP53 do not establish clinical prediction. No classifier, thresholds, or parameters were fitted on these profiles. [METABRIC publication](https://www.nature.com/articles/ncomms11479)

## Outputs and reproducibility

[Validation JSON](network_validation_results.json) contains per-control ranks, size/connectivity correlations, degree-matched draws, and the observed and masked public profile comparisons. [Benchmark JSON](network_benchmark.json) records separate cold/warm graph loading, sparse propagation and pathway aggregation, including medians, p95/p99, traced Python allocation peaks and process RSS snapshots. Warm graph loading still validates disk hashes. Seven cold and 30–40 warm observations make the high percentiles descriptive. RSS snapshots are not total-process peak measurements. These are subgraph measurements, not full-network performance.

| Stage | Median ms | p95 ms | p99 ms | Traced peak bytes |
|---|---:|---:|---:|---:|
| Cold graph load | 660.412 | 677.289 | 680.096 | 21,780,611 |
| Warm graph load | 28.443 | 43.691 | 50.867 | 288,126 |
| Propagation | 0.736 | 0.960 | 1.172 | 10,459 |
| Pathway aggregation | 0.057 | 0.071 | 0.129 | 154,867 |

From the repository root, with the documented Python development dependencies and local pinned METABRIC public inputs:

```powershell
python -B -m ml.pathways.cli download
python -B -m ml.pathways.string_graph download
python -B -m ml.pathways.network_validation "$env:TEMP/network-validation.json" --scope panel
python -B -m ml.pathways.network_benchmark "$env:TEMP/network-benchmark.json" --scope panel
$env:PYTHONPATH = "$pwd/ml/tests;$pwd/ml;$pwd"
$env:MED03_NO_TRAIN = '1'
python -B -m pytest --import-mode=importlib -q -ra
python -B contracts/python/validate.py
python -m ruff check --no-cache ml/pathways
python -m ruff format --check --no-cache ml/pathways
python -m ruff check --no-cache --statistics ml
```

Before implementation, 215 tests passed. With eight network tests, **223 passed**. Shared contract validation passed **29 schemas and 68 fixtures**. Pathway Ruff passed. Whole-ML lint has the same 13 pre-existing findings. The original pathway fingerprints were captured before and after implementation, alongside post-change panel and signature fingerprints, in the benchmark JSON. The existing engine, loaders, shared contracts and frozen predictor/signature files were not edited. [Python interface and proposed contract](NETWORK_INTEGRATION.md)
