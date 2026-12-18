"""Read-only MAF inference for the frozen 0.2.0 research panel."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from collections import defaultdict
from collections.abc import Callable
from contextlib import contextmanager, nullcontext
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType

import numpy as np
from pyfaidx import Fasta, FastaIndexingError, FastaNotFoundError
from scipy.special import expit

from ml.pathways import references
from ml.signatures.input_parser import (
    maf_alleles,
    maf_table,
    normalize_build,
    valid_alleles,
)

from . import competition_model as model

SHA256 = "115e0f6b0ae08467a6ae84321f40c94ab350fc78a1f8aba0ffc93f12f7923158"
BUILD = "GRCh37"
CHROMOSOMES = dict(
    zip(
        (*map(str, range(1, 23)), "X", "Y", "MT"),
        (
            249250621,
            243199373,
            198022430,
            191154276,
            180915260,
            171115067,
            159138663,
            146364022,
            141213431,
            135534747,
            135006516,
            133851895,
            115169878,
            107349540,
            102531392,
            90354753,
            81195210,
            78077248,
            59128983,
            63025520,
            48129895,
            51304566,
            155270560,
            59373566,
            16569,
        ),
        strict=True,
    )
)
REQUIRED = frozenset(
    {
        "Tumor_Sample_Barcode",
        "NCBI_Build",
        "Hugo_Symbol",
        "Chromosome",
        "Start_Position",
        "End_Position",
        "Reference_Allele",
        "Tumor_Seq_Allele2",
        "Variant_Classification",
    }
)
NON_MODEL_CLASSES = frozenset(
    {
        "Silent",
        "Splice_Region",
        "Intron",
        "IGR",
        "RNA",
        "lincRNA",
        "3'UTR",
        "5'UTR",
        "3'Flank",
        "5'Flank",
        "Targeted_Region",
        "De_novo_Start_InFrame",
        "De_novo_Start_OutOfFrame",
        "Start_Codon_Del",
        "Start_Codon_Ins",
        "Start_Codon_SNP",
        "Stop_Codon_Del",
        "Stop_Codon_Ins",
    }
)
EXCLUDED = frozenset({"ADGRA2", "AFDN", "H2BC4", "KMT2D", "LARGE1"})
PATHWAYS = ("R-HSA-109581", "R-HSA-1640170", "R-HSA-73894", "R-HSA-9006934")


class Incompatibility(ValueError):
    """Typed, machine-readable refusal to score the supplied evidence."""

    def __init__(self, code, message, **details):
        super().__init__(message)
        self.code = code
        self.details = details

    def payload(self):
        return {
            "status": "incompatible",
            "applicability": "ineligible",
            "modelVersion": model.VERSION,
            "code": self.code,
            "message": str(self),
            "details": self.details,
        }


@dataclass(frozen=True)
class SampleEvidence:
    sample_id: str
    assay: str
    build: str
    tumor_origin: str
    specimen_type: str
    report_complete: bool
    somatic_only: bool
    callable_genes: tuple[str, ...]
    annotation_source: str
    provenance: str


@dataclass(frozen=True)
class Diagnostics:
    sample_id: str
    assay: str
    build: str
    provenance: str
    annotation_source: str
    selected_rows: int
    duplicate_calls: int
    filtered_calls: int
    excluded_panel_calls: int
    qualifying_calls: int
    mutated_genes: tuple[str, ...]
    aliases: tuple[tuple[str, str], ...]
    unresolved_annotations: tuple[str, ...]
    warnings: tuple[str, ...]


@dataclass(frozen=True)
class Stump:
    feature: str
    source: str
    raw_value: float
    standardized_value: float
    threshold: float
    branch: str
    logit_increment: float


@dataclass(frozen=True)
class Explanation:
    intercept: float
    calibration_offset: float
    stumps: tuple[Stump, ...]
    calibrated_logit: float
    counterfactual_status: str = "unsupported"


@dataclass(frozen=True)
class InferenceResult:
    status: str
    applicability: str
    model_version: str
    artifact_sha256: str
    feature_order: tuple[str, ...]
    features: tuple[float, ...]
    basal_probability: float
    threshold: float
    predicted_class: str
    diagnostics: Diagnostics
    explanation: Explanation


def _freeze(value):
    if isinstance(value, dict):
        return MappingProxyType({k: _freeze(v) for k, v in value.items()})
    if isinstance(value, list):
        return tuple(map(_freeze, value))
    return value


@lru_cache(maxsize=1)
def _resources():
    try:
        artifact = model.load(model.ARTIFACT, expected_sha256=SHA256)
        ref = references.load()
        hgnc = (references.DATA / "hgnc.tsv").read_bytes()
        if hashlib.sha256(hgnc).hexdigest() != references.PINS["hgnc.tsv"]["sha256"]:
            raise ValueError("HGNC checksum mismatch")
    except (OSError, ValueError) as exc:
        raise Incompatibility("resource_unavailable", str(exc)) from exc
    aliases = defaultdict(set)
    with io.TextIOWrapper(io.BytesIO(hgnc), encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            if row["symbol"] in ref.approved:
                for alias in (row["alias_symbol"] + "|" + row["prev_symbol"]).split(
                    "|"
                ):
                    if alias:
                        aliases[alias].add(row["symbol"])
    spec, params = artifact["featureSpec"], artifact["model"]
    genes = spec["genes"]
    order = [f"gene:{g}" for g in genes] + [f"ora:{p}" for p in PATHWAYS]
    numeric = [
        *params["mean"],
        *params["scale"],
        params["intercept"],
        params["learningRate"],
        artifact["calibrationOffset"],
        artifact["threshold"],
    ]
    if (
        artifact["assay"] != model.ASSAY
        or artifact["featureOrder"] != order
        or len(genes) != len(set(genes))
        or len(order) != 172
        or not set(genes) <= ref.approved
        or spec["pathways"]
        != {p: sorted(ref.pathways[p][1] & set(genes)) for p in PATHWAYS}
        or spec["networks"]
        or params["kind"] != "tree"
        or len(params["mean"]) != len(order)
        or len(params["scale"]) != len(order)
        or not np.isfinite(numeric).all()
        or min(params["scale"]) <= 0
        or not 0 < artifact["threshold"] < 1
        or params["learningRate"] <= 0
        or len(params["trees"]) != 45
    ):
        raise Incompatibility(
            "model_incompatible", "Unexpected frozen model or reference metadata"
        )
    for tree in params["trees"]:
        if (
            tree["left"] != [1, -1, -1]
            or tree["right"] != [2, -1, -1]
            or len(tree["feature"]) != 3
            or not 0 <= tree["feature"][0] < len(order)
            or len(tree["threshold"]) != 3
            or len(tree["value"]) != 3
            or not np.isfinite(tree["threshold"] + tree["value"]).all()
        ):
            raise Incompatibility("model_incompatible", "Invalid frozen stump")
    return (
        _freeze(artifact),
        frozenset(ref.approved),
        MappingProxyType({key: frozenset(value) for key, value in aliases.items()}),
    )


def _validate_evidence(evidence, genes):
    if not isinstance(evidence, SampleEvidence) or any(
        not isinstance(value, str) or not value.strip()
        for value in (
            evidence.sample_id,
            evidence.assay,
            evidence.build,
            evidence.tumor_origin,
            evidence.specimen_type,
            evidence.annotation_source,
            evidence.provenance,
        )
    ):
        raise Incompatibility(
            "metadata_required", "Sample-bound provenance is required"
        )
    if evidence.assay != model.ASSAY:
        raise Incompatibility("unsupported_assay", f"Expected {model.ASSAY}")
    if normalize_build(evidence.build) != BUILD:
        raise Incompatibility("unsupported_build", f"Expected {BUILD}")
    if (evidence.tumor_origin, evidence.specimen_type) != ("breast", "primary"):
        raise Incompatibility("unsupported_specimen", "Expected a primary breast tumor")
    if evidence.report_complete is not True or evidence.somatic_only is not True:
        raise Incompatibility(
            "incomplete_evidence", "Require a complete, somatic-only report"
        )
    if not isinstance(evidence.callable_genes, (list, tuple)) or any(
        not isinstance(gene, str) for gene in evidence.callable_genes
    ):
        raise Incompatibility(
            "metadata_required", "Supply a sample-level callable gene list"
        )
    missing = set(genes) - set(evidence.callable_genes)
    if missing:
        raise Incompatibility(
            "incomplete_coverage",
            "All model genes require assay evidence",
            missing_genes=sorted(missing),
        )


def _maf_rows(path, sample_id):
    compressed = path.name.lower().endswith(".maf.gz")
    if not compressed and path.suffix.lower() != ".maf":
        raise Incompatibility("unsupported_format", "Supply annotated .maf or .maf.gz")
    try:
        with (gzip.open if compressed else open)(
            path, "rt", encoding="utf-8-sig", newline=""
        ) as file:
            table = maf_table(file)
            header = table.fieldnames or []
            if not REQUIRED <= set(header) or len(header) != len(set(header)):
                raise Incompatibility(
                    "invalid_header",
                    "Required columns missing or duplicated",
                    missing_columns=sorted(REQUIRED - set(header)),
                )
            samples = set()
            for index, row in enumerate(table, 1):
                sample = row["Tumor_Sample_Barcode"]
                if None in row or None in row.values() or not sample.strip():
                    raise Incompatibility(
                        "invalid_row", "Malformed MAF row or missing barcode", row=index
                    )
                samples.add(sample)
                if sample_id is None and len(samples) > 1:
                    raise Incompatibility(
                        "ambiguous_sample", "Select a tumor sample explicitly"
                    )
                if sample_id is None or sample == sample_id:
                    yield index, row
            if samples and sample_id is not None and sample_id not in samples:
                raise Incompatibility(
                    "sample_not_found", "Selected sample absent from MAF"
                )
    except (OSError, EOFError, UnicodeError, csv.Error) as exc:
        raise Incompatibility("input_unreadable", "Could not read MAF") from exc


def _variant(index, row):
    if normalize_build(row["NCBI_Build"]) != BUILD:
        raise Incompatibility(
            "unsupported_build", f"MAF row must declare {BUILD}", row=index
        )
    for field in ("Sequencing_Type", "sequencingType"):
        if row.get(field, "").strip().upper() not in (
            "",
            "PANEL",
            "TARGETED",
            model.ASSAY,
        ):
            raise Incompatibility(
                "unsupported_assay",
                "MAF sequencing type conflicts with panel",
                row=index,
            )
    if row.get("Mutation_Status", "").strip().casefold() not in ("", "somatic"):
        raise Incompatibility(
            "conflicting_somatic_status",
            "MAF row conflicts with somatic-only evidence",
            row=index,
        )
    if row.get("Strand", "+") != "+":
        raise Incompatibility(
            "invalid_variant",
            "MAF coordinates and alleles require positive strand",
            row=index,
        )
    chrom = row["Chromosome"].strip().upper().removeprefix("CHR")
    chrom = "MT" if chrom == "M" else chrom
    start, end = row["Start_Position"], row["End_Position"]
    ref, alt = maf_alleles(row)
    if (
        not isinstance(alt, str)
        or not valid_alleles(ref.upper(), alt.upper())
        or not re.fullmatch(r"[0-9]{1,10}", start)
        or not re.fullmatch(r"[0-9]{1,10}", end)
    ):
        raise Incompatibility(
            "invalid_variant",
            "Invalid coordinates or single alternate allele",
            row=index,
        )
    start, end = int(start), int(end)
    expected_end = start + (1 if ref == "-" else len(ref) - 1)
    if not 1 <= start <= end <= CHROMOSOMES.get(chrom, 0) or end != expected_end:
        raise Incompatibility(
            "invalid_variant", "Invalid GRCh37 interval or allele span", row=index
        )
    return chrom, start, end, ref.upper(), alt.upper()


def _collect(rows, artifact, approved, aliases, *, reference_bases=None):
    footprint = set(artifact["featureSpec"]["genes"])
    classes = set(artifact["variantClasses"])
    annotations = {}
    affected, remapped, unresolved = set(), set(), set()
    total = duplicates = filtered = excluded = qualifying = 0
    for index, row in rows:
        total += 1
        variant = _variant(index, row)
        chrom, start, end, ref, _ = variant
        if (
            reference_bases is not None
            and ref != "-"
            and reference_bases(chrom, start, end).upper() != ref
        ):
            raise Incompatibility(
                "reference_mismatch",
                "MAF reference allele conflicts with GRCh37",
                row=index,
            )
        symbol = row["Hugo_Symbol"].strip()
        candidates = (
            frozenset({symbol})
            if symbol in approved
            else aliases.get(symbol, frozenset())
        )
        gene = next(iter(candidates)) if len(candidates) == 1 else None
        classification = row["Variant_Classification"]
        if classification not in classes | NON_MODEL_CLASSES:
            raise Incompatibility(
                "invalid_classification", "Unrecognized MAF classification", row=index
            )
        if gene is None:
            unresolved.add(symbol or "<empty>")
        elif gene != symbol:
            remapped.add((symbol, gene))
        annotation = (gene or symbol, classification)
        previous = annotations.get(variant)
        if previous is not None:
            if previous != annotation:
                raise Incompatibility(
                    "conflicting_annotations",
                    "Duplicate variant has conflicting annotations",
                )
            duplicates += 1
            continue
        annotations[variant] = annotation
        if classification not in classes:
            filtered += 1
        elif gene in EXCLUDED or (
            symbol == "MLL2"
            and candidates == {"KMT2D", "KMT2B"}
            and not candidates & footprint
        ):
            excluded += 1
        elif gene is None:
            code = "ambiguous_gene" if candidates else "unmapped_gene"
            raise Incompatibility(
                code,
                "Qualifying call lacks an unambiguous HGNC symbol",
                symbol=symbol,
                candidates=sorted(candidates),
            )
        elif gene not in footprint:
            raise Incompatibility(
                "off_panel_gene",
                "Qualifying call is outside the frozen footprint",
                symbol=gene,
            )
        else:
            qualifying += 1
            affected.add(gene)
    return (
        total,
        duplicates,
        filtered,
        excluded,
        qualifying,
        tuple(sorted(affected)),
        tuple(sorted(remapped)),
        tuple(sorted(unresolved)),
    )


def _build_features(genes, artifact):
    x = model.features([set(genes)], artifact["featureSpec"], artifact["featureOrder"])
    if x.shape != (1, len(artifact["featureOrder"])) or not np.isfinite(x).all():
        raise Incompatibility(
            "invalid_features", "Unexpected feature dimension or non-finite value"
        )
    return x


def _predict(x, artifact):
    raw = float(model.raw_scores(x, artifact["model"])[0])
    return raw, float(expit(raw + artifact["calibrationOffset"]))


def _explain(x, artifact, raw):
    params = artifact["model"]
    z = ((x[0] - params["mean"]) / params["scale"]).astype(np.float32)
    stumps = []
    reconstructed = params["intercept"]
    for tree in params["trees"]:
        feature = tree["feature"][0]
        name = artifact["featureOrder"][feature]
        threshold = tree["threshold"][0]
        left = float(z[feature]) <= threshold
        leaf = tree["left"][0] if left else tree["right"][0]
        increment = params["learningRate"] * tree["value"][leaf]
        reconstructed += increment
        stumps.append(
            Stump(
                name,
                "observed_gene_indicator"
                if name.startswith("gene:")
                else "derived_reactome_ora",
                float(x[0, feature]),
                float(z[feature]),
                threshold,
                "left" if left else "right",
                increment,
            )
        )
    if reconstructed != raw:
        raise Incompatibility(
            "explanation_mismatch", "Stump decomposition does not match score"
        )
    offset = artifact["calibrationOffset"]
    return Explanation(
        params["intercept"], offset, tuple(stumps), reconstructed + offset
    )


def infer_maf(
    path: Path | str,
    *,
    evidence: SampleEvidence,
    sample_id: str | None = None,
    reference_bases: Callable[[str, int, int], str] | None = None,
) -> InferenceResult:
    """Score one complete same-assay report with caller-provided evidence."""
    if sample_id is not None and sample_id != evidence.sample_id:
        raise Incompatibility("sample_mismatch", "Selected sample must match evidence")
    return infer_annotated_rows(
        _maf_rows(Path(path), sample_id),
        evidence=evidence,
        reference_bases=reference_bases,
    )


def infer_annotated_rows(rows, *, evidence, reference_bases=None):
    """Score canonical rows projected to MAF fields through the same scientific gate."""
    artifact, approved, aliases = _resources()
    _validate_evidence(evidence, artifact["featureSpec"]["genes"])
    counts = _collect(
        _bind_rows(rows, evidence.sample_id),
        artifact,
        approved,
        aliases,
        reference_bases=reference_bases,
    )
    warnings = ["external_applicability_unvalidated"]
    if reference_bases is None:
        warnings.append("reference_bases_attested_only")
    if counts[4] == 0:
        warnings.append("no_qualifying_reported_mutations")
    if counts[-1]:
        warnings.append("unresolved_annotations_outside_model")
    diagnostics = Diagnostics(
        evidence.sample_id,
        model.ASSAY,
        BUILD,
        evidence.provenance,
        evidence.annotation_source,
        *counts,
        tuple(warnings),
    )
    x = _build_features(diagnostics.mutated_genes, artifact)
    raw, probability = _predict(x, artifact)
    threshold = artifact["threshold"]
    return InferenceResult(
        "scored",
        "conditional_research",
        model.VERSION,
        SHA256,
        artifact["featureOrder"],
        tuple(x[0].tolist()),
        probability,
        threshold,
        "Basal" if probability >= threshold else "Other",
        diagnostics,
        _explain(x, artifact, raw),
    )


def _bind_rows(rows, sample_id):
    for index, row in rows:
        if row["Tumor_Sample_Barcode"] != sample_id:
            raise Incompatibility(
                "sample_mismatch", "MAF sample does not match evidence"
            )
        yield index, row


@contextmanager
def _indexed_reference(path):
    if path.suffix.lower() == ".gz":
        raise Incompatibility(
            "reference_unavailable", "Use an indexed uncompressed GRCh37 FASTA"
        )
    try:
        with Fasta(
            str(path), as_raw=True, strict_bounds=True, rebuild=False, build_index=False
        ) as fasta:
            names = {}
            for chrom, length in CHROMOSOMES.items():
                for candidate in (
                    chrom,
                    f"chr{chrom}",
                    *(("chrM", "M") if chrom == "MT" else ()),
                ):
                    if candidate in fasta and len(fasta[candidate]) == length:
                        names[chrom] = candidate
                        break
            if names.keys() != CHROMOSOMES.keys():
                raise Incompatibility(
                    "reference_unavailable", "FASTA contig lengths must match GRCh37"
                )
            yield lambda chrom, start, end: fasta[names[chrom]][start - 1 : end]
    except (OSError, FastaIndexingError, FastaNotFoundError) as exc:
        raise Incompatibility(
            "reference_unavailable", "Provide an existing readable FASTA and index"
        ) from exc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("maf", type=Path)
    parser.add_argument("--metadata", type=Path, required=True)
    parser.add_argument("--sample-id")
    parser.add_argument(
        "--reference-fasta", type=Path, help="Existing indexed GRCh37 FASTA"
    )
    args = parser.parse_args()
    try:
        try:
            evidence = SampleEvidence(
                **json.loads(args.metadata.read_text(encoding="utf-8-sig"))
            )
        except (OSError, ValueError, TypeError) as exc:
            raise Incompatibility(
                "metadata_required", "Invalid sample evidence JSON"
            ) from exc
        source = (
            _indexed_reference(args.reference_fasta)
            if args.reference_fasta
            else nullcontext()
        )
        with source as bases:
            result = asdict(
                infer_maf(
                    args.maf,
                    evidence=evidence,
                    sample_id=args.sample_id,
                    reference_bases=bases,
                )
            )
    except Incompatibility as exc:
        print(json.dumps(exc.payload()))
        return 2
    print(json.dumps(result, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
