# Judge readiness for general tumor MAF analysis

The workflow reports observed mutation spectra and Reactome enrichment where their inputs support them. The saved subtype score is available only for the narrowly defined METABRIC_173 research use case.

| Capability | Readiness | Conditions |
|---|---|---|
| Single-tumor MAF ingestion | **READY** | GRCh37 or GRCh38, a matching tumor barcode, declared assembly provenance, and a verified somatic-only source. Supports plain and gzip MAF. Mixed samples and contradictory build or somatic evidence fail the request. |
| SBS96 observed spectrum | **READY** | Requires a matching FASTA. Observed counts describe the submitted callset, including for a panel. Non-SBS and rejected alleles are counted separately. |
| ID83 observed spectrum | **READY** | Uses the existing Phase 1 classifier on reference-checked simple indels. MAF insertions use the left flanking base and deletions use the preceding base as the VCF anchor. Complex and unclassifiable events stay out of ID83. Native public verification used GRCh37. |
| SBS96 signature activities | **CONDITIONAL** | Existing v3.6 genome-reference fitter for declared complete WGS reports and nonempty spectra. Finite fits describe research attribution and weak or low-count fits can be unstable. |
| ID83 signature activities | **CONDITIONAL** | Existing v3.6 GRCh37 NNLS requires a verified ID matrix and a complete WGS indel report. GRCh38 ID83 fitting and assay-specific panel/exome signature activities are **BLOCKED**. |
| Reactome ORA | **READY** | Trustworthy, eligible HGNC-approved gene annotations and a valid assay background. The existing default uses Reactome-annotated genes for WGS. WES, panel or unknown assay require an explicit eligible HGNC universe. An explicit universe may include genes without Reactome annotations. |
| STRING network influence | **CONDITIONAL** | Explicit opt-in runs the existing pinned STRING 12.0 panel graph. The output reports node count, observed gene overlap and graph coverage. Diffusion is experimental. Full genome-scale diffusion is **BLOCKED**. |
| METABRIC Basal-versus-other subtype | **CONDITIONAL** | Only GRCh37 primary breast tumor reports with literal METABRIC_173 panel provenance, complete somatic reporting, gene annotation and coverage evidence for all 168 genes. External applicability is unvalidated. Generic tumor prediction, other assays, VCF subtype inference and counterfactuals are **BLOCKED**. |
| Clonal resistance and clinical treatment | **BLOCKED from MAF alone** | The clonal service requires separately sourced measurements and evidence. The general analysis emits no resistance forecast. |

PCAWG used whole-genome sequencing across tumor types. COSMIC activities are fitted against the specified reference profiles and represent estimates conditional on the observed event spectrum. [PCAWG study](https://www.nature.com/articles/s41586-020-1969-6) · [COSMIC SBS profiles](https://cancer.sanger.ac.uk/signatures/sbs/) · [GDC MAF format](https://docs.gdc.cancer.gov/Data/File_Formats/MAF_Format/)

## Integrated entry point

```python
from ml.prediction.tumor_maf import AnalysisOptions, TumorMetadata, analyze_tumor_maf

result = analyze_tumor_maf(
    "tumor.maf.gz",
    "GRCh37",
    TumorMetadata(
        sample_id="tumor-barcode",
        assembly_source="reference assembly manifest ID",
        provenance="authorized somatic callset record",
        somatic_only=True,
        sequencing_type="WGS",
        report_complete=True,
        annotation_source="trusted variant annotation pipeline and release",
    ),
    AnalysisOptions(
        fasta="hs37d5.fa",
        fasta_assembly="GRCh37",
        id_reference="COSMIC_v3.6_ID_GRCh37.txt",
    ),
)
```

The Python return type is `TumorAnalysis`. Its stage results separate SBS96 and ID83 observed spectra, both signature fits, Reactome statistics, experimental STRING influence, and subtype prediction. Each stage carries a status, reason codes, and data where available. An unsupported score returns `prediction_unavailable` with model identity and reasons. A malformed request or global evidence conflict raises `InputIncompatibility`. The CLI returns exit 2 and a JSON error for these failures, and exit 0 for a valid request even if individual stages are unavailable.

From the repository root, one command runs the general workflow and writes JSON to stdout.

```powershell
python -B -m ml.prediction.tumor_maf 'C:/data/tumor.maf.gz' --assembly GRCh37 --metadata 'C:/data/tumor.json' --fasta 'C:/refs/hs37d5.fa' --fasta-assembly GRCh37 --id-reference 'C:/refs/COSMIC_v3.6_ID_GRCh37.txt'
```

The sidecar uses the `TumorMetadata` fields shown in Python. `sequencing_type` accepts `WGS`, `WES`, `PANEL`, or null. `assembly_source` resolves provenance when the MAF source omits its build column. If the file declares a conflicting build, analysis stops. Sample and somatic provenance are caller attestations and the service checks contradictions. Provide `--pathway-universe` as a JSON array of assay-eligible HGNC symbols for targeted data. Add `--network` to opt in. The Phase 1 FASTA helper may create or repair a local FASTA index.

The MAF needs `Tumor_Sample_Barcode`, `Chromosome`, `Start_Position` or `Start_position`, `Reference_Allele` and `Tumor_Seq_Allele2`. Hyphen-encoded indels require `End_Position` or `End_position`. Use positive-strand reference coordinates. Malformed records, allele-reference mismatches, and redundant duplicates are reported by row and reason. Without usable reference sequence the workflow can still run ORA on trusted reported annotations, with the spectrum stages marked unavailable. Under the coding-event query policy, qualifying classes reuse the Phase 3 class allowlist, and exact HGNC symbols are checked against the pinned reference. Unknown symbols, missing annotations, and conflicting annotations for duplicate alleles cannot nominate genes. The pathway results are conditional on that query and its declared background. No locus-to-gene assignments are invented. Existing Phase 1 and Phase 2 algorithms are reused.

## Predictor verification

`competition-panel-0.2.0-research.json` is a gradient-boosted **ensemble of 45 depth-one trees**. The checksum-pinned model consumes 168 distinct-gene indicators and four Reactome ORA scores. The saved training means and scales standardize inputs, then branch comparisons use float32 values. Each tree adds its learning-rate-weighted selected leaf to the raw intercept in artifact order. The saved calibration offset is then added, followed by the sigmoid and the stored threshold. The exact explanation reports each branch decision and its logit increment. The audit verifies the intercept-plus-increments identity against the artifact's actual scorer. The previous Phase 3 holdout audit reproduced 235 stored probabilities exactly, with 40,420 bit-identical features against the reconstructed training pipeline. The archived per-patient feature matrix and external same-assay biological calibration remain unavailable. [Phase 3 compatibility report](MAF_COMPATIBILITY_REPORT.md)

## Additive handoff for Pallav and Clonal

For Pallav's review, expose stage statuses and provenance alongside existing outputs as an additive integration. Use the existing approved adapters for compatible individual results. Keep the typed orchestration result internal until an exchange contract is approved. Preserve separate sample, assay, assembly, report-completeness, and annotation attestations. Neither assay labels nor the listed affected genes constitute sample-level coverage evidence. Retain source-file checksums and apply normal patient-data access controls.

For the clonal service one-sample autosomal clonality baseline, pass the canonical `ClonalRequest` and `MutationProfile` through the owned adapter. Supply one `sampleMetadata` item with measured `tumourPurity`. Each resolved PASS mutation needs a stable `mutationId`, matching `sampleId`, `genomeBuild`, `chromosome`, 1-based inclusive `position` and `endPosition`, `referenceAllele`, `alternateAllele` and measured `vaf` as a fraction. If available, pass `totalReadDepth` and `alternateReadCount` from the same measurement. Clonal checks their VAF consistency and uses them for conditional read-count uncertainty. Supply positive local clonal `totalCopyNumber` per mutation or exactly one covering copy-number segment with matching sample, build and chromosome. Pass measured or independently justified `metadata.clonality.mutationMultiplicities[mutationId]`, positive and no greater than local copy number. A generic MAF cannot supply purity, copy number or mutation multiplicity from coordinates alone. Keep missing measurements unavailable.

The separate clonal `ResistanceRequest` requires the same analysis ID and molecular profile, matching clonal result and drug IDs, measured paired quantitative control and treated population replicates with duration, and matching cancer, therapy, mutation and published evidence references. The output is a research assay ratio when these requirements are met. The general MAF result contains neither those assays nor resistance probabilities. [Clonal request](../../contracts/v1/ClonalRequest.schema.json) · [Normalized mutation](../../contracts/v1/NormalizedMutation.schema.json) · [Resistance request](../../contracts/v1/ResistanceRequest.schema.json)

## Reproduction

Run from the repository root. Use the previously verified native PCAWG consensus MAF prefix, indexed hs37d5 FASTA, and pinned COSMIC ID matrix. The audit verifies the MAF prefix and FASTA SHA-256 values before running. It materializes one complete PCAWG aliquot and one public METABRIC panel specimen in a temporary directory and records aggregate results only. [Public native MAF and reference source pins](../signatures/phase1_completion_results.json)

```powershell
python -m pip install --target "$env:TEMP/med03-api-deps" -r ml/requirements.txt
$env:PYTHONPATH = "$env:TEMP/med03-api-deps;$pwd/ml/tests;$pwd/ml;$pwd"
$env:MED03_NO_TRAIN = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -m pytest --import-mode=importlib -q -ra
python -B contracts/python/validate.py
python -m ruff check --no-cache ml/prediction ml/signatures/input_parser.py ml/app/engines/signatures/indel.py
python -m ruff format --check --no-cache ml/prediction ml/signatures/input_parser.py ml/app/engines/signatures/indel.py
python -B -m ml.prediction.judge_maf_audit --pcawg-prefix "$env:TEMP/med03-phase1-maf-8m.gz" --fasta ml/signatures/pcawg_cache/genome.fa --id-reference ml/tmp/id.txt |
    Set-Content -Encoding utf8 "$env:TEMP/judge-maf-audit.json"
foreach ($section in 'signatures', 'panel', 'pathways') {
    python -B -m ml.profiling.benchmark $section "$env:TEMP/judge-maf-$section.json"
}
```

## Validation results

- **Public PCAWG WGS.** The 16,168-row native somatic report yielded 15,273 SBS and 669 classified indels. One duplicate allele was rejected. All 96 SBS bins matched the published spectrum and all 83 ID83 bins matched the previously verified SigProfiler spectrum. The COSMIC v3.6 fit reconstruction cosines were 0.9952 for SBS and 0.9924 for ID83. These assess reconstruction, while biological activity truth remains unavailable. Reactome tested 2,722 pathways. STRING represented 4 of 107 query genes on its 204-node graph. Subtype was unavailable.
- **Public METABRIC panel.** Two calls passed reference checks, and Reactome tested 1,075 pathways in the explicit model-footprint background used for this demo. Sample-level coverage evidence was absent, so subtype prediction was unavailable. Genome-wide signature fitting was also unavailable.
- **Synthetic and negative controls.** Known SBS and ID83 channels matched their expected bins. A synthetic eligible panel specimen reproduced the frozen model's probability and exact explanation. Tests cover unknown tumor origin, mixed samples, wrong assembly, missing assay coverage, missing annotations or reference sequence, empty and malformed calls, and CLI outcomes.
- **Repository verification.** 270 Python tests passed, covering 11 new cases. All 15 frozen fingerprints matched. Contract validation passed 29 schemas and 68 fixtures. Scoped Ruff lint and formatting passed. Both saved model hashes matched their pre-existing pins.

The [machine-readable results](judge_maf_results.json) contain application-cold and warm p50 and p95 latency and peak traced Python bytes for each stage. Application-cold clears the catalogue, Reactome and graph parse caches while the Python process and OS cache remain warm. The end-to-end benchmark uses the public PCAWG WGS specimen with STRING enabled. Its prediction stage measures eligibility rejection. A separate synthetic panel benchmark measures actual subtype scoring and explanation. The benchmarks exclude downloads, FASTA hashing and JSON rendering. Tracing captures Python allocations rather than total native process memory.

| Workload | Cache state | p50 (ms) | p95 (ms) | Peak traced Python bytes |
|---|---|---:|---:|---:|
| Public WGS end to end with STRING | Application-cold | 3,224.4 | 3,242.7 | 75,366,219 |
| Public WGS end to end with STRING | Warm | 1,738.2 | 3,103.3 | 30,836,877 |
| Synthetic subtype stage with explanation | Application-cold | 1,698.6 | 1,925.5 | 81,116,167 |
| Synthetic subtype stage with explanation | Warm | 7.1 | 9.9 | 66,308 |
