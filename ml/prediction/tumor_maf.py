"""Single-sample tumor MAF research orchestration and CLI."""

import argparse
import csv
import gzip
import json
from collections import Counter
from collections.abc import Callable
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path

from pyfaidx import FastaIndexingError, FastaNotFoundError

from ml.app.engines.signatures import indel
from ml.pathways import engine, network, references, string_graph
from ml.signatures import cosmic_loader, decomposition, sbs96
from ml.signatures.fasta_index import indexed_fasta
from ml.signatures.input_parser import (
    allele_records,
    maf_record,
    maf_table,
    normalize_build,
)

from . import competition_model, maf_inference
from .dataset import INCLUDED

BASE_FIELDS = {
    "Chromosome",
    "Reference_Allele",
    "Tumor_Seq_Allele2",
    "Tumor_Sample_Barcode",
}
STUDY_TYPES = {"WGS", "WES", "PANEL"}
FASTA_ERRORS = (OSError, FastaIndexingError, FastaNotFoundError)


@dataclass(frozen=True)
class TumorMetadata:
    sample_id: str
    assembly_source: str
    provenance: str
    somatic_only: bool
    sequencing_type: str | None = None
    report_complete: bool = False
    annotation_source: str | None = None
    tumor_origin: str | None = None
    specimen_type: str | None = None
    assay: str | None = None
    callable_genes: tuple[str, ...] = ()


@dataclass(frozen=True)
class AnalysisOptions:
    fasta: Path | None = None
    fasta_assembly: str | None = None
    id_reference: Path | None = None
    pathway_universe: tuple[str, ...] | None = None
    enable_network: bool = False
    bootstrap_signatures: bool = False


@dataclass(frozen=True)
class RejectedCall:
    row: int
    reason: str
    mutation_id: str | None = None


@dataclass(frozen=True)
class StageResult:
    status: str
    reasons: tuple[str, ...] = ()
    data: dict | None = None


@dataclass(frozen=True)
class TumorAnalysis:
    sample_id: str
    genome_build: str
    assembly_source: str
    provenance: str
    sequencing_type: str | None
    assay: str | None
    tumor_origin: str | None
    specimen_type: str | None
    somatic_only: bool
    report_complete: bool
    annotation_source: str | None
    reference_fasta: str | None
    reference_fasta_assembly: str | None
    input_rows: int
    accepted_alleles: int
    rejected_calls: tuple[RejectedCall, ...]
    sbs96_spectrum: StageResult
    id83_spectrum: StageResult
    sbs96_activities: StageResult
    id83_activities: StageResult
    reactome_enrichment: StageResult
    string_influence: StageResult
    prediction: StageResult


class InputIncompatibility(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _input_calls(path, build, metadata):
    compressed = path.name.lower().endswith(".maf.gz")
    if not compressed and path.suffix.lower() != ".maf":
        raise InputIncompatibility(
            "unsupported_format", "Expected a .maf or .maf.gz file"
        )
    calls = []
    samples = set()
    count = 0
    with (gzip.open if compressed else open)(
        path, "rt", encoding="utf-8-sig", newline=""
    ) as stream:
        table = maf_table(stream)
        header = table.fieldnames or []
        fields = set(header)
        if (
            not BASE_FIELDS <= fields
            or not fields.intersection({"Start_Position", "Start_position"})
            or len(fields) != len(header)
        ):
            raise InputIncompatibility(
                "invalid_header", "Required MAF columns missing or duplicated"
            )
        for count, row in enumerate(table, 1):
            sample = row["Tumor_Sample_Barcode"]
            if sample:
                samples.add(sample)
            if len(samples) > 1:
                raise InputIncompatibility("mixed_samples", "Supply a single-tumor MAF")
            _validate_row_context(row, build, metadata)
            if (
                None in row
                or None in row.values()
                or not sample
                or sample != sample.strip()
            ):
                calls.append(
                    {"row": count, "error": "malformed_row_or_missing_barcode"}
                )
                continue
            parsed = maf_record(row, build)
            for call in allele_records(parsed, count, build, ".maf"):
                call["gene"] = row.get("Hugo_Symbol") or ""
                call["classification"] = row.get("Variant_Classification") or ""
                if "error" not in call:
                    _check_interval(call, row)
                calls.append(call)
    if samples and samples != {metadata.sample_id}:
        raise InputIncompatibility(
            "sample_mismatch", "MAF barcode conflicts with metadata"
        )
    _flag_gene_conflicts(calls)
    return calls, count


def _flag_gene_conflicts(calls):
    annotations = {}
    for call in calls:
        if "error" not in call:
            key = tuple(call[k] for k in ("chrom", "pos", "ref", "alt"))
            annotation = (call["gene"].strip(), call["classification"])
            first, original = annotations.setdefault(key, (call, annotation))
            if annotation != original:
                first["gene_conflict"] = call["gene_conflict"] = True


def _validate_row_context(row, build, metadata):
    declared = row.get("NCBI_Build")
    if declared and normalize_build(declared) != build:
        raise InputIncompatibility(
            "assembly_conflict", "MAF row conflicts with the declared assembly"
        )
    if "NCBI_Build" in row and declared == "":
        raise InputIncompatibility(
            "assembly_conflict", "MAF build column contains a blank value"
        )
    evidence_type = row.get("Sequencing_Type") or row.get("sequencingType")
    if (
        evidence_type
        and metadata.sequencing_type
        and evidence_type.upper() != metadata.sequencing_type
    ):
        raise InputIncompatibility(
            "assay_conflict", "MAF sequencing type conflicts with metadata"
        )
    status = row.get("Mutation_Status")
    if status and status.strip().casefold() != "somatic":
        raise InputIncompatibility(
            "somatic_conflict", "MAF row contradicts somatic-only provenance"
        )


def _check_interval(call, row):
    end = row.get("End_Position") or row.get("End_position")
    if row.get("Strand", "+") != "+":
        call["error"] = "positive_reference_strand_required"
        return
    ref, alt, pos = (call[k] for k in ("ref", "alt", "pos"))
    if end and (
        not end.isascii()
        or not end.isdecimal()
        or len(end) > 10
        or int(end) != pos + (1 if ref == "-" else len(ref) - 1)
    ):
        call["error"] = "invalid_maf_end_position"
    elif "-" in (ref, alt) and not end:
        call["error"] = "indel_end_position_required"


def _unique(calls):
    accepted, rejected, seen = [], [], set()
    for call in calls:
        if "error" in call:
            rejected.append(_rejection(call))
            continue
        identity = tuple(call[key] for key in ("chrom", "pos", "ref", "alt"))
        if identity in seen:
            rejected.append(_rejection(call, "duplicate"))
            continue
        seen.add(identity)
        accepted.append(call)
    return accepted, tuple(rejected)


def _rejection(call, reason=None):
    return RejectedCall(call["row"], reason or call["error"], call.get("mutationId"))


def _sbs(calls, build, options):
    if options.fasta is None:
        accepted, rejected = _unique(calls)
        return (
            StageResult("unavailable", ("reference_fasta_required",)),
            accepted,
            (),
            rejected,
        )
    try:
        counts, audit = sbs96.profile(calls, Path(options.fasta), build)
    except FASTA_ERRORS as exc:
        accepted, rejected = _unique(calls)
        return (
            StageResult("unavailable", ("reference_fasta_unavailable", str(exc))),
            accepted,
            (),
            rejected,
        )
    except ValueError as exc:
        raise InputIncompatibility("invalid_reference_fasta", str(exc)) from exc
    accepted = audit["accepted"] + audit["nonSBS"]
    # Missing SBS context prevents classification but does not invalidate a checked allele.
    accepted += [
        r
        for r in audit["rejected"]
        if r["error"] in {"missing flank", "ambiguous context"}
    ]
    spectrum = StageResult(
        "ok",
        data={
            "counts": counts,
            "accepted": audit["acceptedCount"],
            "rejected": audit["rejectedCount"],
            "non_sbs": audit["nonSBSCount"],
        },
    )
    return (
        spectrum,
        accepted,
        audit["nonSBS"],
        tuple(_rejection(r) for r in audit["rejected"]),
    )


def _id83(calls, options, sbs):
    if sbs.data is None:
        return StageResult("unavailable", sbs.reasons)
    try:
        return _catalogue_id83(calls, options.fasta)
    except FASTA_ERRORS as exc:
        return StageResult("unavailable", ("reference_fasta_unavailable", str(exc)))


def _catalogue_id83(calls, fasta):
    counts = dict.fromkeys(indel.CHANNELS, 0)
    rejected = []
    with indexed_fasta(fasta) as genome:
        for call in calls:
            ref, alt = call["ref"], call["alt"]
            if len(ref) == len(alt) and "-" not in (ref, alt):
                continue
            chrom = call["chrom"]
            seq = genome[chrom if chrom in genome else "chr" + chrom]
            start = call["pos"] - 1
            try:
                if "-" in (ref, alt):
                    start, ref, alt = anchor_maf_indel(seq, start, ref, alt)
                counts[indel.channel(seq, start, ref, alt)] += 1
            except ValueError as exc:
                rejected.append(asdict(_rejection(call, str(exc))))
    return StageResult(
        "ok",
        data={"counts": counts, "accepted": sum(counts.values()), "rejected": rejected},
    )


def anchor_maf_indel(sequence, start, ref, alt):
    """Convert native MAF flanking/inclusive coordinates to a VCF anchor."""
    start -= int(alt == "-")
    if start < 0 or (ref == "-" and start + 1 >= len(sequence)):
        raise ValueError("missing indel anchor")
    anchor = sequence[start : start + 1]
    return start, anchor + ref.replace("-", ""), anchor + alt.replace("-", "")


def _activities(spectrum, build, metadata, options, *, is_id=False):
    if spectrum.data is None:
        return StageResult("unavailable", spectrum.reasons)
    if metadata.sequencing_type != "WGS" or metadata.report_complete is not True:
        return StageResult(
            "unavailable", ("complete_wgs_report_required_for_activity",)
        )
    if not spectrum.data["accepted"]:
        return StageResult("unavailable", ("empty_spectrum",))
    if is_id and build != "GRCh37":
        return StageResult("unavailable", ("verified_grch38_id83_reference_unavailable",))
    if is_id and options.id_reference is None:
        return StageResult("unavailable", ("pinned_grch37_id_reference_required",))
    counts = spectrum.data["counts"]
    try:
        if is_id:
            data = indel.decompose(counts, Path(options.id_reference).read_bytes(), build=build, bootstrap=options.bootstrap_signatures)
            data["reference_sha256"] = indel.ID_REFERENCE_SHA256
        else:
            data = decomposition.fit(counts, cosmic_loader.load(build), bootstrap=options.bootstrap_signatures)
    except (OSError, RuntimeError, ValueError) as exc:
        return StageResult(
            "unavailable", ("activity_reference_or_fit_failed", str(exc))
        )
    return StageResult("conditional", ("research_fit",), data)


@lru_cache(maxsize=1)
def _pathway_reference():
    # Private read-only use of the existing checksum-verified reference.
    return references.load()


def _gene_evidence(calls, approved):
    evidence = []
    unresolved = Counter()
    seen = set()
    for call in calls:
        if call.get("gene_conflict"):
            unresolved["conflicting_duplicate_annotations"] += 1
            continue
        if call["classification"] not in INCLUDED:
            if not call["classification"]:
                unresolved["missing_consequence"] += 1
            continue
        gene = call["gene"].strip()
        if gene not in approved:
            unresolved[gene or "<missing gene>"] += 1
            continue
        identity = tuple(call[key] for key in ("chrom", "pos", "ref", "alt"))
        if identity not in seen:
            seen.add(identity)
            evidence.append(
                network.MutationEvidence(
                    call.get("sourceMutationId") or f"row-{call['row']}",
                    gene,
                    call["classification"],
                )
            )
    return tuple(evidence), dict(sorted(unresolved.items()))


def _gene_context(calls, metadata):
    if not metadata.annotation_source:
        return (), {}, None, ("trusted_gene_annotation_required",)
    try:
        ref = _pathway_reference()
    except (OSError, ValueError) as exc:
        return (), {}, None, ("pathway_reference_unavailable", str(exc))
    evidence, unresolved = _gene_evidence(calls, ref.approved)
    reasons = () if evidence else ("no_eligible_approved_genes",)
    return evidence, unresolved, ref, reasons


def _ora(context, universe):
    evidence, unresolved, ref, reasons = context
    if not reasons and universe is None:
        reasons = ("assay_gene_universe_required",)
    if reasons:
        return StageResult("unavailable", reasons, {"unresolved": unresolved})
    try:
        result = engine.analyze(
            sorted({r.gene for r in evidence}),
            ref,
            list(universe) if universe else None,
        )
    except ValueError as exc:
        return StageResult(
            "unavailable",
            ("enrichment_inapplicable", str(exc)),
            {"unresolved": unresolved},
        )
    result["unresolvedAnnotations"] = unresolved
    return StageResult("ok", data=result)


def _network(context, universe, enabled, *, display=False):
    if not enabled:
        return StageResult("disabled", ("explicit_network_opt_in_required",))
    evidence, unresolved, ref, reasons = context
    if reasons:
        return StageResult("unavailable", reasons, {"unresolved": unresolved})
    try:
        graph = string_graph.load_graph(scope="panel")
        result = network.analyze(
            network.NetworkRequest(evidence, universe=universe or None), ref, graph
        )
    except (OSError, RuntimeError, ValueError) as exc:
        return StageResult("unavailable", ("network_inapplicable", str(exc)))
    result.pop("enrichment")
    for row in result["pathways"]:
        row.pop("enrichment")
    result["unresolvedAnnotations"] = unresolved
    result["observedGraphCoverage"] = {
        "nodes": len(graph.genes),
        "query_genes": len({r.gene for r in evidence}),
        "query_genes_in_graph": len(
            {r.gene for r in evidence}.intersection(graph.genes)
        ),
    }
    if display:
        shown = set(result["propagatedScores"]) | {row.gene for row in evidence}
        direct = {row.gene for row in evidence}
        adjacency = graph.adjacency().tocoo()
        result["displayGraph"] = {
            "nodes": [{"id": gene, "direct": gene in direct} for gene in sorted(shown)],
            "edges": [
                {
                    "source": graph.genes[i],
                    "target": graph.genes[j],
                    "weight": float(weight),
                }
                for i, j, weight in zip(
                    adjacency.row, adjacency.col, adjacency.data, strict=True
                )
                if i < j and graph.genes[i] in shown and graph.genes[j] in shown
            ],
        }
    return StageResult("experimental", ("limited_panel_graph",), result)


def _prediction(input_file, build, metadata, rejected, row_count, *, infer=None):
    reasons = []
    if build != maf_inference.BUILD:
        reasons.append("unsupported_build")
    if metadata.assay != competition_model.ASSAY or metadata.sequencing_type != "PANEL":
        reasons.append("unsupported_assay")
    if (metadata.tumor_origin, metadata.specimen_type) != ("breast", "primary"):
        reasons.append("unsupported_or_unknown_specimen")
    if not metadata.callable_genes:
        reasons.append("coverage_evidence_required")
    if not metadata.annotation_source or metadata.report_complete is not True:
        reasons.append("complete_annotated_report_required")
    # Duplicate and SBS-only context diagnostics do not invalidate an eligible report.
    if any(
        r.reason not in {"duplicate", "missing flank", "ambiguous context"}
        for r in rejected
    ):
        reasons.append("malformed_or_reference_rejected_calls")
    identity = {
        "model_version": competition_model.VERSION,
        "artifact_sha256": maf_inference.SHA256,
    }
    if reasons:
        return StageResult("prediction_unavailable", tuple(reasons), identity)
    try:
        evidence = maf_inference.SampleEvidence(
            metadata.sample_id,
            metadata.assay,
            build,
            metadata.tumor_origin,
            metadata.specimen_type,
            metadata.report_complete,
            metadata.somatic_only,
            metadata.callable_genes,
            metadata.annotation_source,
            metadata.provenance,
        )
        score = (
            infer(evidence)
            if infer is not None
            else maf_inference.infer_maf(
                input_file,
                evidence=evidence,
                sample_id=metadata.sample_id if row_count else None,
            )
        )
    except maf_inference.Incompatibility as exc:
        return StageResult(
            "prediction_unavailable",
            (exc.code,),
            {**identity, "incompatibility": exc.payload()},
        )
    return StageResult(
        "conditional", ("external_applicability_unvalidated",), asdict(score)
    )


def _validate_request(reference_assembly, metadata, options):
    build = normalize_build(reference_assembly)
    if build not in sbs96.BUILDS:
        raise InputIncompatibility("unsupported_assembly", "Expected GRCh37 or GRCh38")
    for required in (metadata.sample_id, metadata.assembly_source, metadata.provenance):
        if (
            not isinstance(required, str)
            or not required.strip()
            or required.strip() != required
        ):
            raise InputIncompatibility(
                "metadata_required",
                "Supply sample ID, assembly source and report provenance",
            )
    if metadata.somatic_only is not True:
        raise InputIncompatibility(
            "somatic_evidence_required", "Require provenance for a somatic-only callset"
        )
    if (
        metadata.sequencing_type is not None
        and metadata.sequencing_type not in STUDY_TYPES
    ):
        raise InputIncompatibility(
            "unsupported_sequencing_type", "Expected WGS, WES, PANEL or null"
        )
    if options.fasta is not None and normalize_build(options.fasta_assembly) != build:
        raise InputIncompatibility(
            "assembly_conflict", "Declared FASTA assembly conflicts with sample"
        )
    if options.pathway_universe is not None and (
        not isinstance(options.pathway_universe, (list, tuple))
        or not options.pathway_universe
    ):
        raise InputIncompatibility(
            "invalid_universe", "Provide a nonempty assay-callable HGNC gene list"
        )
    return build


def _run(input_file, reference_assembly, metadata, options, perform: Callable):
    build = _validate_request(reference_assembly, metadata, options)
    path = Path(input_file)
    try:
        calls, rows = perform(
            "mutation_ingestion", lambda: _input_calls(path, build, metadata)
        )
    except (OSError, EOFError, UnicodeError, csv.Error) as exc:
        raise InputIncompatibility("input_unreadable", "Could not read MAF") from exc
    return analyze_calls(
        calls,
        rows,
        build,
        metadata,
        options,
        perform,
        lambda rejected: _prediction(path, build, metadata, rejected, rows),
    )


def analyze_calls(
    calls, rows, build, metadata, options, perform, predict, *, display_network=False
):
    """Run the same stages on either parsed MAF calls or canonical stored variants."""
    sbs, accepted, non_sbs, rejected = perform(
        "sbs96_spectrum", lambda: _sbs(calls, build, options)
    )
    ids = perform("id83_spectrum", lambda: _id83(non_sbs, options, sbs))
    sbs_fit = perform(
        "sbs96_activities", lambda: _activities(sbs, build, metadata, options)
    )
    id_fit = perform(
        "id83_activities",
        lambda: _activities(ids, build, metadata, options, is_id=True),
    )
    genes = perform("gene_annotation", lambda: _gene_context(accepted, metadata))
    # Empty tuple selects the existing annotated Reactome universe for WGS only.
    universe = options.pathway_universe
    if universe is None and metadata.sequencing_type == "WGS":
        universe = ()
    ora = perform("reactome_enrichment", lambda: _ora(genes, universe))
    string = perform(
        "string_influence",
        lambda: _network(
            genes, universe, options.enable_network, display=display_network
        ),
    )
    prediction = perform("subtype_prediction", lambda: predict(rejected))
    return TumorAnalysis(
        metadata.sample_id,
        build,
        metadata.assembly_source,
        metadata.provenance,
        metadata.sequencing_type,
        metadata.assay,
        metadata.tumor_origin,
        metadata.specimen_type,
        metadata.somatic_only,
        metadata.report_complete,
        metadata.annotation_source,
        str(options.fasta) if options.fasta else None,
        options.fasta_assembly,
        rows,
        len(accepted),
        rejected,
        sbs,
        ids,
        sbs_fit,
        id_fit,
        ora,
        string,
        prediction,
    )


def analyze_tumor_maf(
    input_file: Path | str,
    reference_assembly: str,
    metadata: TumorMetadata,
    options: AnalysisOptions = AnalysisOptions(),
) -> TumorAnalysis:
    """Analyze one somatic MAF while independently gating every downstream result."""
    return _run(
        input_file, reference_assembly, metadata, options, lambda _stage, fn: fn()
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("maf", type=Path)
    parser.add_argument("--assembly", required=True)
    parser.add_argument("--metadata", type=Path, required=True)
    parser.add_argument("--fasta", type=Path)
    parser.add_argument("--fasta-assembly")
    parser.add_argument("--id-reference", type=Path)
    parser.add_argument(
        "--pathway-universe",
        type=Path,
        help="JSON array of assay-callable HGNC symbols",
    )
    parser.add_argument("--network", action="store_true")
    args = parser.parse_args()
    try:
        metadata = TumorMetadata(
            **json.loads(args.metadata.read_text(encoding="utf-8-sig"))
        )
        universe = (
            json.loads(args.pathway_universe.read_text(encoding="utf-8-sig"))
            if args.pathway_universe
            else None
        )
        options = AnalysisOptions(
            args.fasta, args.fasta_assembly, args.id_reference, universe, args.network
        )
        result = analyze_tumor_maf(args.maf, args.assembly, metadata, options)
        print(json.dumps(asdict(result), allow_nan=False))
    except InputIncompatibility as exc:
        print(
            json.dumps(
                {"status": "input_unavailable", "code": exc.code, "message": str(exc)}
            )
        )
        return 2
    except (OSError, ValueError, TypeError) as exc:
        print(
            json.dumps(
                {
                    "status": "input_unavailable",
                    "code": "invalid_request",
                    "message": str(exc),
                }
            )
        )
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
