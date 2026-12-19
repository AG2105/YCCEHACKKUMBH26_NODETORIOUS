# Drug intelligence and cancer cohorts

These modules serve versioned public research reference datasets alongside the clinical evidence pipeline. Sign in and open **Drug intelligence** or **Cancer cohorts** in the workspace. Drug names open experimental measurements; cohorts expose split selection, raw mutation/clinical context through the API, and gene-overlap retrieval. Existing CIViC case evaluations continue independently.

## Current preparation

Two small public subsets were successfully imported locally on 2026-12-18:

| Dataset | Release | Contents |
| --- | --- | --- |
| `prism-secondary-19q4` | `19q4-prefix-500` | First 500 PRISM curve rows: 494 AUC measurements, 2 compounds, 410 cell lines; 6 failed STR-authentication rows rejected |
| `brca-tcga-pan-cancer` | `2026-12-18-subset20` | 20 sequenced TCGA samples, 1,679 mutation records; 18 train, 1 dev, 1 held-out |

These are pipeline checks, not representative or adequately powered ML training datasets. A source-order prefix can be dominated by very few drugs. Every response includes coverage metadata in its release manifest. Generated files are Git-ignored: teammates must import their own release or copy the complete generated directory and verify its hashes. A shared MongoDB does **not** share these filesystem references.

## Prepare reference files

Run in `backend/` after `npm install`. `RESEARCH_DATA_DIR` optionally overrides the default project `reference/` directory. The API and import commands must use the same directory. Imports publish a manifest only after all files validate; an existing release cannot be overwritten. Use a new version when source data or preparation changes.

Download a bounded subset from the official PRISM 19Q4 files:

```sh
npm run drugs:download-prism -- --limit 500
```

The downloader streams curve file `20237739` and joins primary tissue from cell-line metadata file `20237769` using exact DepMap IDs. It does not treat drug indications as cell-line cancer types. Authentication failures are rejected and counted. The release is labeled as a subset. To inspect another subset size, use a new `--version`; `--limit` supports at most 100000 rows.

Import a downloaded GDSC fitted-response file:

```sh
npm run drugs:import -- \
  --input /absolute/path/GDSC2_fitted_dose_response.xlsx \
  --source GDSC2 --dataset gdsc2 --version release8_5-local1 \
  --source-version 'GDSC release 8.5' \
  --source-url 'https://www.cancerrxgene.org/downloads/bulk_download' \
  --license-url 'https://www.cancerrxgene.org/help'
```

Use the actual source release and its applicable reuse terms. CSV, TSV and XLSX are supported; the first spreadsheet sheet must contain headers. XLSX is limited to 64 MiB; export larger workbooks as CSV for streaming import. Input files are limited to 1 GiB. Required columns: `DRUG_ID`, `DRUG_NAME`, `COSMIC_ID` (or `SANGER_MODEL_ID`), and at least one of `LN_IC50`/`AUC`. Optional columns include `CELL_LINE_NAME`, `TCGA_DESC`, `PUTATIVE_TARGET`, assay IDs and concentration bounds. GDSC1 and GDSC2 remain separate namespaces. An explicit `--limit` marks truncated input as a subset.

PRISM local long-form imports use `--source PRISM` with `broad_id`, `depmap_id`, `name` and default `auc`. For a different supported measurement provide `--metric`, `--value-column`, and `--unit`. IC50 requires a declared concentration unit (`micromolar`, `nanomolar`, or `molar`). Do not import a wide matrix as long-form rows. Cell-line mutation feature matrices are not supplied by these drug-response files; a later mutation join needs an explicit source-ID crosswalk and independent mutation data.

Prepare a public cohort:

```sh
npm run cohorts:import -- \
  --study brca_tcga_pan_can_atlas_2018 \
  --dataset brca-tcga-pan-cancer --version 2026-12-18-subset20 \
  --source-version 'cBioPortal public snapshot 2026-12-18' \
  --sample-limit 20 --seed med03-v1
```

Only public studies are accepted. Study discovery is available at `/api/v1/cohorts/studies`. The importer selects sequenced samples in sorted sample-ID order, up to the specified bound (default 100, maximum 10000). If a study has multiple mutation profiles, supply `--profile` explicitly. IDs, mutation profile, clinical attributes and patient outcomes must align. No uploaded case data is involved. A study reference genome such as hg19 is retained; no implicit coordinate liftover occurs.

## Postman

Import `backend/postman/research-data.postman_collection.json` and set its `token` collection variable to your existing login token. Dataset/version variables already point to the locally verified subsets listed above.

Base URL: `http://localhost:8000/api/v1`. Use the existing login endpoint and attach `Authorization: Bearer <token>` on every request. All successful responses use the standard `{success:true,data,requestId}` envelope. Page size defaults to 25, maximum 100.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/drugs/datasets` | Installed releases and provenance |
| GET | `/drugs/datasets/{id}/{version}` | Manifest, hashes, QC statistics, coverage |
| GET | `/drugs/datasets/{id}/{version}/drugs?search=EGFR` | Search compounds by source ID, name or source target annotation |
| GET | `/drugs/datasets/{id}/{version}/measurements?metric=AUC` | Paginated original measurements |
| GET | `/drugs/contracts` | Machine-readable measurement/drug/manifest schemas |
| GET | `/cohorts/studies?search=breast` | Live public-study discovery (requires network) |
| GET | `/cohorts/datasets` | Installed cohort manifests |
| GET | `/cohorts/datasets/{id}/{version}` | Cohort manifest and split preparation details |
| GET | `/cohorts/datasets/{id}/{version}/samples?split=train` | Mutations, raw clinical attributes and survival fields |
| GET | `/cohorts/datasets/{id}/{version}/features?split=train` | Sparse gene feature rows, labels and outcomes |
| GET | `/cohorts/datasets/{id}/{version}/vocabulary` | Gene to feature-index mapping |
| GET | `/cohorts/datasets/{id}/{version}/splits` | Immutable patient-group split assignments and seed |
| POST | `/cohorts/datasets/{id}/{version}/similar` | Gene-overlap retrieval from train/dev samples |
| GET | `/cohorts/contracts` | Machine-readable sample and manifest schemas |

For example:

```http
GET http://localhost:8000/api/v1/drugs/datasets/prism-secondary-19q4/19q4-prefix-500/drugs
GET http://localhost:8000/api/v1/cohorts/datasets/brca-tcga-pan-cancer/2026-12-18-subset20/samples?split=train
```

Send this JSON to the cohort `/similar` endpoint:

```json
{"genes":["TP53","PIK3CA","BRCA1"],"limit":10}
```

Measurement filters are exact `drugId`, `cellLineId`, `cancerType`, `metric`; get IDs from the returned records and URL-encode them. Cohort samples/features accept `split` (`train`, `dev`, `held_out`, default `train`) and exact `cancerType`. Table endpoints accept `page` and `limit`. Imports are server-side CLI operations; there are no unauthenticated upload/import HTTP endpoints.

## Interpretation and ML handoff

**Drug intelligence:** a record means “this source measured this value for this drug on this cell line.” GDSC `LN_IC50` stays in `ln(micromolar)`, AUC stays dimensionless, and original source identifiers are retained. A measured zero remains zero; missing/invalid values are not filled. PRISM fitted AUC can exceed one and is preserved with a warning. Values are not pooled across metrics, doses, sources or releases. Targets are putative source annotations. There is no fitted drug recommendation or patient-response predictor in this module.

**Clonal:** these assays are reference data for a separately validated response model. His current resistance engine needs paired treated/control population assays. AUC/IC50 are not those inputs, and this implementation does not convert them into clone kill rates, resistance labels, or response probabilities.

**Cancer cohorts / Anuj:** `features.ndjson` has `sampleId`, `groupId`, `split`, `mutatedGeneIndices`, `unseenGeneCount`, cancer label and survival outcomes. `vocabulary.ndjson` maps indices to genes. Fit transformations and models on `train` only; tune on `dev`; reserve `held_out` for final evaluation. This release does not train or evaluate a classifier. A single-cancer subset cannot validate a multicancer classifier.

Split assignment hashes `seed + NUL + groupId` with SHA-256 and fixed 70/15/15 thresholds. All samples belonging to a patient share a split; TCGA patient groups share a namespace across studies. Small releases can have empty splits and are not reseeded to improve metrics. Different seed settings or unrecognized duplicate patients across independent studies can break global split consistency; use the same seed and an explicit patient crosswalk when combining releases. Splitting is not stratified by cancer label or outcome.

Gene feature columns come only from train samples. A sparse zero means no recorded mutation, not confirmed wild type. Missing survival time/event stays null. Overall survival is not a treatment-specific response. Similarity is Jaccard overlap of observed mutated genes; it excludes held-out samples and is not a prognosis or clinical similarity score. Selecting held-out in the table does not add those samples to retrieval.

## Storage and verification

Each release contains immutable NDJSON tables and `manifest.json` with source URLs/version, retrieval time, record counts, rejected-row diagnostics and per-file SHA-256/byte checks. Runtime reads verify integrity and fail visibly on modified files. Reference browsing works offline after import, except live study discovery. There is no graph database requirement for these tables.

Pagination and retrieval scan the chosen NDJSON file with bounded result memory. These first implementations are suitable for reference exploration, not concurrent queries over very large full-release files; add indexed storage before that workload. Cohort import loads its bounded records into memory. Drug imports stream CSV/TSV, while XLSX parsing loads the bounded workbook. Generated reference files must be deployed separately from Git.

Sources: [GDSC field definitions](https://cog.sanger.ac.uk/cancerrxgene/GDSC_release8.5/GDSC_Fitted_Data_Description.pdf), [official PRISM downloads](https://depmap.org/repurposing/), [DepMap terms](https://depmap.org/portal/terms/), [cBioPortal API](https://docs.cbioportal.org/web-api-and-clients/).
