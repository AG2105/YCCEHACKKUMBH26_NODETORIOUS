# Reference resources and reproducible scientific services

Use Python 3.11 and `ml/requirements.txt`. Recorded integration versions for core dependencies are pinned in that single file. From repository root:

```bash
python3.11 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements.txt
export PYTHONPATH="$PWD:$PWD/ml"
ml/.venv/bin/python -m uvicorn app.scientific_main:app --host 127.0.0.1 --port 8001 --no-access-log
# Separate terminal, same PYTHONPATH:
ml/.venv/bin/python -m uvicorn app.clonal_main:app --host 127.0.0.1 --port 8002 --no-access-log
```

The scientific service has canonical `/health`, an operational `/capabilities` sidecar, `/api/v1/signatures/analyze` and `/api/v1/pathways/analyze`. The clonal service retains its existing five endpoints. The legacy `app.main` signature route also calls the real adapter; its legacy health/status and other stub routes are not the canonical integration service. Use `app.scientific_main` for the Node adapter.

## SBS signatures

The official COSMIC v3.6 GRCh38 SBS matrix is already present locally, ignored by Git and SHA256 verified:
`a93e33d45fdace6e08778f80ca87c6d784da71a6eb4fa9cf7775380f6daffec7`.
Reproduce acquisition using the existing owner script:

```bash
ml/.venv/bin/python -m reference.signatures.download_references --genome-build GRCh38
```

Actual mutation-file inference additionally requires a matching human FASTA and existing `.fai`. No human reference FASTA was downloaded in this milestone. Before obtaining one, inspect `df -h`, source release, expected compressed/uncompressed storage, checksum and indexing time. Obtain the exact assembly/release from an approved official source, such as [Ensembl FTP](https://www.ensembl.org/info/data/ftp/index.html). Verify the publisher's checksum before extraction. Never substitute a tiny synthetic test FASTA for a tumour reference.

Explicitly index an acquired local FASTA:

```bash
ml/.venv/bin/python -c 'from pyfaidx import Fasta; Fasta("/absolute/path/verified-reference.fa").close()'
export REFERENCE_FASTA_GRCH38=/absolute/path/verified-reference.fa
# Or REFERENCE_FASTA_GRCH37 for the separately acquired matching assembly.
```

Restart the Python service with that environment. `/capabilities` verifies indexed resource presence, chromosome-1 assembly length and matrix hash. Only after it reports the required build should `SIGNATURE_ML_ENABLED=true` be supplied to **both** Express and worker. Execution still checks reference/readiness. The adapter requires one explicitly WGS sample, rejects incompatible REF/filtered records, computes real trinucleotide SBS96 and NNLS, preserves source/model versions and excludes non-SBS variants with explicit warnings. Indel signature decomposition is unimplemented. WES/panel opportunity correction and genomic signature uncertainty remain unavailable.

## Reference-aware preprocessing

`app.services.reference_normalization.ReferenceNormalizer` verifies REF, anchors supported unanchored alleles and left-aligns simple supported indels against the indexed matching assembly. A source-to-normalized mapping is returned; historical profile IDs are never rewritten.

```bash
PYTHONPATH="$PWD:$PWD/ml" ml/.venv/bin/python -m scripts.normalize_reference \
  --input source.maf --fasta /absolute/path/verified-reference.fa \
  --genome-build GRCh38 --output derived.vcf --mapping source-mapping.json
```

Unanchored insertions require the explicitly confirmed between-bases convention (position is preceding base) and `--allow-unanchored-between-bases`; deletions use the first deleted base. Do not enable this option for a source whose coordinate convention is unknown. Unresolved records remain in the mapping. The VCF has unknown genotype and intentionally does not invent/readapt VAF, purity or CN. Reingest as an explicitly derived research profile with original-profile/reference release/mapping provenance in metadata. Automatic HTTP reprocessing/version linkage and preservation of all source measurements are not implemented; keep the original file and mapping. No liftover or structural-variant normalization is attempted.

## Pathways and other providers

The production pathway handler uses a bounded real STRING/Reactome workflow (maximum 25 input genes, STRING score >=700, no neighbor expansion), not a genome-wide reference. UniProt cross references resolve STRING ENSP proteins to ENSG genes only when the protein ID matches; unresolved IDs stay null. Reactome maps reviewed human UniProt accessions and preserves stable R-HSA IDs. See `reference/networks` for the owner's larger snapshot builder; genome-wide snapshot generation was not run.

Unit-mutation seeds and personalized PageRank (restart 0.15) define the deterministic research baseline. Sum of member-node mass is the pathway score, and per-mutation contributions use linearity. Scores are uncalibrated, not biological severity. Pathway memberships overlap; sums across pathways need not equal one. Missing memberships, service failures and unmapped genes must not be interpreted as an absence of disrupted biology.

Official AlphaFold [field changes](https://www.ebi.ac.uk/pdbe/news/breaking-changes-afdb-predictions-api) rename entryId to modelEntityId and coverage fields to sequenceStart/sequenceEnd. Both forms are supported. Only provider-supplied download URLs are returned; no structure URL is invented. Access restrictions are not bypassed. RCSB structures remain available independently; reference/predicted structures are not mutation-specific conformations.

## Cohorts and predictive benchmark

No approved labelled cohort or trained model is available locally. Reuse `ml/scripts/download_references.py` and `ml/docs/DATASETS.md` for explicit provider-hosted checksum-pinned acquisition after confirming open access and per-file terms. GDC controlled data requires its authorized workflow; do not invent access credentials or labels. Select the task, target cohort, source manifest, license and cohort/patient split before evaluating.

`ml/scripts/prepare_benchmark.py` joins reviewed labels (`sampleId,patientId,cohortId,label`) to one-to-one actual feature tables (`gene_*`, `sig_*`, `path_*`). `ml/scripts/evaluate_prediction.py` evaluates the predeclared ten-gene baseline and signature/pathway logistic models on the same held-out cohort, rejects patient leakage and missing labels, fits imputation/scaling on training only, computes AUROC with patient bootstrap intervals and two ablations, and stores model/feature/version metadata. Its metadata input must include `datasetVersion`, `sourceUrl`, `license`, `task`, `featureExtractionVersion`, `preRegisteredHeldOutCohort` and `featuresFitOnHeldOut:false`. No predictive improvement is promised. Local/global prediction serving and explanation are intentionally unavailable until artifacts and feature extraction are verified.

## Profile-to-cohort comparison

The production `cohortComparison` analysis module compares one uploaded profile's observed gene symbols with the imported cBioPortal cohort datasets under `reference/cohorts/generated/`. Import a reviewed public study with an explicit dataset ID, version, source release and sample limit:

```sh
cd backend
npm run cohorts:import -- --study <study-id> --profile <mutation-profile-id> \
  --dataset <dataset-id> --version <version> --source-version <pinned-release> \
  --sample-limit 1000
```

The profile analysis automatically includes `cohortComparison`. It uses every installed cohort version when there are at most 10 datasets and 20,000 reference samples total; otherwise select no more than 10 objects such as `{"datasetId":"metabric","version":"v1"}` in `parameters.cohortComparison.datasets`. It accepts one sample with 1-250 usable gene symbols and at most 20 cancer-type groups per dataset. It deduplicates repeat samples by patient, excludes held-out patients, and summarizes groups with mean/median/maximum Jaccard overlap, shared and recorded gene counts, and per-profile-gene prevalence with Wilson 95% intervals.

The upload itself does not establish whether a specimen is cancerous or benign. These comparisons do not account for locus callability or harmonize assay panels; missing or unrecorded variants are not confirmed wild type. No p-values, outcome predictions, or diagnosis are produced. No compatible imported dataset results in an explicit skipped module, not an empty successful result.
