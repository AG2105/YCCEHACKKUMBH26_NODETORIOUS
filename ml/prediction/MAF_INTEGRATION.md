# MED-03 research MAF integration

## Python interface proposed for Pallav

```python
from pathlib import Path
from ml.prediction.maf_inference import Incompatibility, SampleEvidence, infer_maf

try:
    result = infer_maf(
        Path("unseen.maf"),
        evidence=SampleEvidence(
            sample_id="research-specimen",
            assay="METABRIC_173",
            build="GRCh37",
            tumor_origin="breast",
            specimen_type="primary",
            report_complete=True,
            somatic_only=True,
            callable_genes=verified_callable_genes,
            annotation_source=annotation_pipeline_and_release,
            provenance=sample_assay_and_report_record,
        ),
        sample_id="research-specimen",
    )
except Incompatibility as error:
    failure = error.payload()
```

`infer_maf(path: Path | str, *, evidence: SampleEvidence, sample_id: str | None = None, reference_bases: Callable[[str, int, int], str] | None = None) -> InferenceResult`

Use the tumor sample barcode in the evidence. A single-barcode MAF may omit the explicit selector. For multiple barcodes, pass a selector matching the evidence sample ID. Each row must be structurally valid. Variant validation applies to the selected sample only. A header-only MAF can represent a verified zero-call report for the evidence sample. A file containing only other samples fails.

Construct the caller attestations from a validated assay record, sample-level callability data and annotation/reporting provenance. `callable_genes` contains canonical symbols from independent sample-level evidence covering all 168 model genes. The specimen must use the original assay and compatible reportable variant calling and annotation criteria. `report_complete` means the report covers all reportable somatic calls for this specimen using those criteria. `somatic_only` identifies report provenance, and any contradictory per-row mutation status fails. `annotation_source` identifies the trusted annotation workflow and release, and `provenance` identifies the evidence record. Authenticating the attestations is an integration responsibility.

Required MAF fields are `Tumor_Sample_Barcode`, `NCBI_Build`, `Hugo_Symbol`, `Chromosome`, `Start_Position`, `End_Position`, `Reference_Allele`, `Tumor_Seq_Allele2` and `Variant_Classification`. Optional `Tumor_Seq_Allele1`, strand, sequencing type and somatic status are checked when supplied. Use one reported alternate per row, GRCh37 primary chromosomes and positive-strand alleles. A hyphen represents the empty allele. Substitutions and deletions use inclusive reference span, and insertions use adjacent flanking coordinates. For independent reference allele checks, pass a trusted GRCh37 reader taking normalized chromosome and 1-based inclusive start/end, or use the CLI's existing-index FASTA option. Without it, diagnostics include `reference_bases_attested_only`. The CLI reads a locally cached, pinned HGNC/Reactome release and an optional existing FASTA index.

### Proposed outputs

A successful result carries `status="scored"` and `applicability="conditional_research"`, artifact version and SHA-256, ordered feature names and values, Basal probability, threshold, label, diagnostics and an exact stump explanation. Diagnostics include sample, assay, build and caller provenance, counts, aliases, unresolved annotations and warnings. The explanation records all 45 branch choices and weighted logit increments, the intercept, calibration offset and calibrated logit. The counterfactual status is `unsupported`.

Errors carry `status="incompatible"`, `applicability="ineligible"`, `modelVersion`, `code`, `message`, and `details`. Numeric scores are available only on successful requests.

| Error group | Codes |
|---|---|
| Sample and evidence | `metadata_required`, `incomplete_evidence`, `incomplete_coverage`, `sample_mismatch`, `ambiguous_sample`, `sample_not_found` |
| Scope | `unsupported_assay`, `unsupported_build`, `unsupported_specimen`, `unsupported_format` |
| File and variants | `input_unreadable`, `invalid_header`, `invalid_row`, `invalid_variant`, `invalid_classification`, `conflicting_somatic_status`, `conflicting_annotations`, `unmapped_gene`, `ambiguous_gene`, `off_panel_gene`, `reference_mismatch`, `reference_unavailable` |
| Frozen execution | `resource_unavailable`, `model_incompatible`, `invalid_features`, `explanation_mismatch` |

The Python types and CLI JSON are internal research interfaces pending Pallav's review. Integration should authorize access to sample evidence and handle diagnostics as patient-specific. The predictor caches immutable model/reference resources and keeps sample calls and predictions request-local.

## Read-only CLI

Run from the repository root. The metadata JSON uses the `SampleEvidence` keys in the Python example, with a JSON array for `callable_genes`. The CLI prints a JSON result to stdout and returns 0 for a score or 2 for incompatible input.

```powershell
python -B -m ml.prediction.maf_inference 'C:/data/unseen.maf.gz' --metadata 'C:/data/evidence.json'
python -B -m ml.prediction.maf_inference 'C:/data/cohort.maf' --metadata 'C:/data/evidence.json' --sample-id 'research-specimen' --reference-fasta 'C:/refs/hs37d5.fa'
```

This repeatable smoke command writes synthetic input and evidence in pytest's temp directory, runs the real CLI and verifies its JSON and exit codes. Its attestations apply only to the fixture.

```powershell
python -B -m pytest --import-mode=importlib -q ml/prediction/tests/test_maf_inference.py::test_cli_end_to_end
```
