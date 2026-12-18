# MED-03 Phase 2 • Reactome over-representation analysis

Python 3.11+, from the repository root. This module runs locally without a service. It sends no gene lists to external systems.

## Setup and smoke test

```powershell
python -m pip install -r requirements-ml.txt -r contracts/python/requirements.txt ruff
python -B -m ml.pathways.cli download
Set-Content genes.json '["BRCA1","BRCA2","RAD51","PALB2","BARD1","RAD51C","RAD51D"]' -Encoding ascii
python -B -m ml.pathways.cli analyze --input genes.json --output enrichment.json --analysis-id example --contract-output pathway-v1.json
python -B -m pytest -q ml/pathways/tests
python -m ruff check --no-cache ml/pathways
python -m ruff format --check --no-cache ml/pathways
```

Use fresh output paths. Omit both optional contract flags for the detailed report alone. Keep sensitive inputs and output files outside version control. Invalid inputs produce a JSON error on stderr and exit code 2. The official integration test skips if the download manifest is absent.

For this illustrative list, the pinned snapshots yielded 2,722 tests, 32 with BH q ≤ 0.05 and zero unmapped genes. The first result was R-HSA-9709603 with 7 of 24 eligible members, p ≈ 7.45e−20 and q ≈ 5.63e−17. This deliberately related list demonstrates the calculation. It provides no evidence that a particular molecular interaction is impaired.

## Inputs and background

Use exact approved HGNC symbols, case sensitive. A top-level array uses the default universe. A JSON object accepts genes and an optional universe, for example

```json
{"genes":["BRCA1","BRCA2"],"universe":["BRCA1","BRCA2","EGFR","KRAS","TP53","RAD51"]}
```

Choose the universe before testing. For a panel or filtered study, supply every gene that could have been called under the same assay and quality criteria. The small example only demonstrates syntax. Unknown symbols, whitespace, aliases without exact approved matches, malformed objects, empty lists, entirely unmapped queries, queries outside an explicit universe and degenerate comparisons fail. No identifier conversion occurs. Repeated symbols contribute once and appear in the duplicate lists.

* Default background consists of all 11,296 approved symbols annotated in this release. Approved query genes without membership appear in unmappedGenes and are excluded from this conditional test.
* An explicit background retains all supplied approved symbols, including unannotated genes. They contribute to the population and sample sizes when present, with no known membership. Review unannotatedBackgroundGenes. Missing annotations do not establish biological absence.

## Statistics and output

For each pathway intersected with the background, N is backgroundSize, n is querySize, K is pathwaySize and k is overlap. The one-sided p-value is P(X ≥ k) for X hypergeometric(N, K, n), computed with scipy.stats.hypergeom.sf(k−1, N, K, n). Skip only constant sets (K=0 or K=N). Benjamini–Hochberg adjustment via scipy.stats.false_discovery_control includes all other sets, even when k=0. The detailed report sorts all rows by qValue, pValue and pathwayId. Each row includes name and affectedGenes (the observed intersection). The report includes mapped genes, QC lists, method, testedPathways, source metadata and a SHA-256 digest of sorted unique background symbols joined with LF, without a trailing newline. Preserve the original universe for reruns.

The null assumes exchangeable sampling without replacement. Mutation opportunities vary with gene length, coverage, mutability and ascertainment. Better-studied genes have more annotations. Nested pathways share genes and yield dependent tests. BH control relies on independence or suitable positive dependence. A q-value is an adjusted p-value, not the probability a pathway is causal. The engine does not estimate functional disruption, direction, prognosis, drug response or clinical actionability.

## Provenance

The downloader pins [Reactome release 92 human GMT](https://download.reactome.org/92/ReactomePathways.gmt.zip) and the [HGNC complete set dated 2026-12-01](https://storage.googleapis.com/public-download-files/hgnc/archive/archive/monthly/tsv/hgnc_complete_set_2026-12-01.tsv). See the [Reactome release archive](https://zenodo.org/records/15126939) and [HGNC archive documentation](https://www.genenames.org/download/). The first verified retrieval was 2026-12-18 UTC. These snapshots have different dates. Changes in nomenclature can exclude historical names. Of 2,751 human pathway rows and 45,585 approved symbols, the join excluded 431 distinct unmatched GMT strings, including viral entries. Inspect excludedReferenceSymbols before interpretation.

[references.py](references.py) pins SHA-256 values for both downloads. The ignored data/manifest.json records version, URL, digest and UTC retrieval time. Checksums are verified again before analysis. If a checksum fails, inspect the source and use a fresh cache after resolving the discrepancy. There is no synthetic fallback.

## Shared contract and coordination

The optional export validates against contracts/v1/PathwayResult.schema.json through the shared Python validator. It includes only q ≤ 0.05 rows. Affected genes are overlaps. disruptionScore and uncertainty are null, mutation and propagation arrays are empty. graphVersion identifies the Reactome release. The export preserves provenance and warns about the separate statistics report.

Proposal for Pallav and consumers of pathways and similarity: retain v1 and consider a versioned ORA result with required nonnegative integer backgroundSize, querySize, testedPathways, pathwaySize and overlap, finite pValue and qValue in [0,1], correction method, universe digest, mapped and unmapped symbols. Keep the detailed local output until producer and consumer fixtures and validators agree. No backend adapters or public routes are registered here.
