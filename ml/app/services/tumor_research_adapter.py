"""Canonical-profile bridge to the validated MED-03 research stages."""

import json
import os
from dataclasses import asdict
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from time import perf_counter

from jsonschema import Draft202012Validator, FormatChecker

from app.core.exceptions import ResourceUnavailable
from app.services.contract_validation import validate
from app.services.signature_adapter import reference
from ml.pathways.cli import canonical as canonical_ora
from ml.prediction import maf_inference as panel
from ml.prediction import tumor_maf as science
from ml.signatures.fasta_index import indexed_fasta

CONTRACT = (
    Path(__file__).resolve().parents[3] / "contracts/v2/TumorResearchResult.schema.json"
)


@lru_cache(maxsize=1)
def validator():
    return Draft202012Validator(
        json.loads(CONTRACT.read_bytes()), format_checker=FormatChecker()
    )


def _text(value):
    return value.strip() if isinstance(value, str) and value.strip() else None


def _symbols(value):
    return (
        tuple(value)
        if isinstance(value, list) and all(isinstance(v, str) and v for v in value)
        else ()
    )


def profile_metadata(profile):
    if len(profile["sampleMetadata"]) != 1:
        raise ValueError("One tumour sample required")
    sample = profile["sampleMetadata"][0]
    context = sample["metadata"].get("med03", {})
    if not isinstance(context, dict):
        raise science.InputIncompatibility(
            "invalid_attestation", "Invalid MED-03 attestations"
        )
    source = _text(context.get("provenance"))
    return (
        science.TumorMetadata(
            sample_id=sample["sampleId"],
            assembly_source="Canonical MutationProfile.genomeBuild",
            provenance=source or "Canonical mutation profile",
            somatic_only=context.get("somaticOnly") is True and source is not None,
            sequencing_type=sample["sequencingType"],
            report_complete=context.get("reportComplete") is True
            and source is not None
            and not profile["dataQuality"]["rejectedCount"],
            annotation_source=_text(context.get("annotationSource")),
            tumor_origin=(
                "breast"
                if (sample["cancerType"] or "").strip().lower()
                in {"breast", "breast cancer", "breast carcinoma", "invasive breast carcinoma"}
                else (sample["cancerType"] or "").strip().lower() or None
            ),
            specimen_type=(sample["sampleType"] or "").lower() or None,
            assay=_text(context.get("assay")),
            callable_genes=_symbols(context.get("callableGenes")),
        ),
        sample["genomeBuild"],
        _symbols(context.get("pathwayUniverse")),
    )


def annotated_rows(profile):
    for index, row in enumerate(profile["mutations"], 1):
        yield (
            index,
            {
                "Chromosome": row["chromosome"],
                "Start_Position": str(row["position"]),
                "End_Position": str(row["endPosition"]),
                "Reference_Allele": row["referenceAllele"],
                "Tumor_Seq_Allele2": row["alternateAllele"],
                "Variant_Classification": row["consequence"] or "",
                "Hugo_Symbol": row["gene"] or "",
                "NCBI_Build": row["genomeBuild"],
                "Tumor_Sample_Barcode": row["sampleId"],
            },
        )


def _calls(profile):
    calls = []
    for index, row in enumerate(profile["mutations"], 1):
        call = {
            "row": index,
            "mutationId": row["mutationId"],
            "sourceMutationId": row["mutationId"],
            "chrom": row["chromosome"],
            "pos": row["position"],
            "ref": row["referenceAllele"],
            "alt": row["alternateAllele"],
            "gene": row["gene"] or "",
            "classification": row["consequence"] or "",
        }
        if row["filters"] and row["filters"] != ["PASS"]:
            call["error"] = "filtered_mutation"
        calls.append(call)
    return calls


def run(payload):
    if set(payload) != {"request", "network"} or type(payload["network"]) is not bool:
        raise ValueError("Expected canonical request and network opt-in boolean")
    request = payload["request"]
    validate("ProfileAnalysisRequest", request)
    profile = request["profile"]
    if len(profile["mutations"]) > 50000:
        raise ValueError("Profile exceeds scientific record limit")
    metadata, build, universe = profile_metadata(profile)
    start, tick = datetime.now(UTC), perf_counter()
    times = {}

    def perform(name, operation):
        began = perf_counter()
        try:
            return operation()
        except science.InputIncompatibility:
            raise
        except (OSError, RuntimeError, ValueError):
            if name in {"sbs96_spectrum", "gene_annotation"}:
                raise
            return science.StageResult("failed", ("scientific_stage_failed",))
        finally:
            times[name] = (perf_counter() - began) * 1000

    try:
        fasta = reference(build)
    except (OSError, ValueError, ResourceUnavailable):
        fasta = None
    id_path = os.getenv("COSMIC_ID_GRCH37")
    options = science.AnalysisOptions(
        fasta=fasta,
        fasta_assembly=build if fasta else None,
        id_reference=Path(id_path) if id_path else None,
        pathway_universe=universe or None,
        enable_network=payload["network"],
        bootstrap_signatures=True,
    )

    def prediction(rejected):
        if profile["sourceFiles"][0]["format"] != "MAF":
            return science.StageResult(
                "prediction_unavailable", ("verified_panel_maf_required",)
            )
        if fasta is None:
            return science.StageResult(
                "prediction_unavailable", ("reference_fasta_required",)
            )

        def infer(evidence):
            with indexed_fasta(fasta) as genome:

                def bases(chrom, start, end):
                    key = chrom if chrom in genome else "chr" + chrom
                    return genome[key][start - 1 : end]

                return panel.infer_annotated_rows(
                    annotated_rows(profile), evidence=evidence, reference_bases=bases
                )

        return science._prediction(
            None, build, metadata, rejected, len(profile["mutations"]), infer=infer
        )

    stages = {}
    prediction_context = {
        "syntheticFixture": profile["sampleMetadata"][0]["metadata"].get(
            "syntheticFixture"
        )
        is True
    }
    rejected = ()
    if metadata.somatic_only:
        calls = _calls(profile)
        try:
            result = science.analyze_calls(
                calls,
                profile["dataQuality"]["recordCount"],
                build,
                metadata,
                options,
                perform,
                prediction,
                display_network=True,
            )
            rejected = result.rejected_calls
        except science.InputIncompatibility:
            raise ValueError("Reference assembly conflicts with the profile") from None
        for name in (
            "sbs96_spectrum",
            "id83_spectrum",
            "sbs96_activities",
            "id83_activities",
            "reactome_enrichment",
            "string_influence",
            "prediction",
        ):
            raw = getattr(result, name)
            if (
                name == "prediction"
                and raw.status == "prediction_unavailable"
                and raw.data
            ):
                prediction_context.update(raw.data)
            reason_codes = [
                r
                for r in raw.reasons
                if r.replace("_", "").isalnum() and r == r.lower()
            ]
            status = {
                "ok": "completed",
                "conditional": "completed",
                "experimental": "completed",
                "disabled": "skipped",
            }.get(raw.status, raw.status)
            stages[name] = {
                "status": status,
                "reasons": reason_codes,
                "data": raw.data
                if name != "prediction" or status == "completed"
                else None,
            }
            if (
                name in {"sbs96_activities", "id83_activities"}
                and status == "completed"
            ):
                stages[name]["data"] = {
                    **raw.data,
                    "fittingMethod": "Non-negative least squares (NNLS)",
                }
    else:
        for name in (
            "sbs96_spectrum",
            "id83_spectrum",
            "sbs96_activities",
            "id83_activities",
            "reactome_enrichment",
            "string_influence",
            "prediction",
        ):
            stages[name] = {
                "status": "prediction_unavailable"
                if name == "prediction"
                else "unavailable",
                "reasons": ["somatic_provenance_required"],
                "data": None,
            }

    result = {
        "schemaVersion": "2.0.0",
        "analysisId": request["analysisId"],
        "module": "tumorResearch",
        "moduleVersion": "tumor-research-2",
        "status": "COMPLETED",
        "data": {
            "analysisId": request["analysisId"],
            "profileId": profile["profileId"],
            "sampleId": metadata.sample_id,
            "genomeBuild": build,
            "researchOnly": True,
            "input": {
                "sources": profile["sourceFiles"],
                "quality": profile["dataQuality"],
                "storedAlleles": len(profile["mutations"]),
                "rejected": [asdict(r) for r in rejected],
                "predictionContext": prediction_context,
            },
            "stageMs": times,
            "stages": stages,
        },
        "warnings": [],
        "errors": [],
        "startedAt": start.isoformat(),
        "completedAt": datetime.now(UTC).isoformat(),
        "durationMs": (perf_counter() - tick) * 1000,
        "provenance": {
            "schemaVersion": "1.0.0",
            "softwareVersion": "tumor-research-2",
            "sources": [],
            "notes": [
                "Research results. Sources and limitations are attached per stage."
            ],
        },
    }
    validator().validate(result)
    return result


def ora_profile(request):
    validate("ProfileAnalysisRequest", request)
    profile = request["profile"]
    metadata, _, universe = profile_metadata(profile)
    if not metadata.somatic_only:
        raise ValueError("Somatic report provenance required")
    if metadata.sequencing_type == "WGS" and not universe:
        universe = ()
    elif not universe:
        raise ValueError("Assay gene universe required")
    eligible = [call for call in _calls(profile) if "error" not in call]
    stage = science._ora(science._gene_context(eligible, metadata), universe)
    if stage.status != "ok":
        raise ResourceUnavailable("Reactome enrichment unavailable")
    return canonical_ora(stage.data, request["analysisId"])


def anchor_rows(payload):
    if (
        set(payload) != {"build", "rows"}
        or payload["build"] not in science.sbs96.BUILDS
    ):
        raise ValueError("Expected supported build and MAF indels")
    if not isinstance(payload["rows"], list) or len(payload["rows"]) > 5000:
        raise ValueError("Indel batch is too large")
    fasta = reference(payload["build"])
    anchored = []
    with indexed_fasta(fasta) as genome:
        for row in payload["rows"]:
            try:
                chrom, ref, alt = row["chromosome"], row["ref"], row["alt"]
                start, end = int(row["position"]), int(row["end"])
                if (
                    not isinstance(ref, str)
                    or not isinstance(alt, str)
                    or (ref == "-") == (alt == "-")
                ):
                    raise ValueError
                ref, alt = ref.upper(), alt.upper()
                if set(ref + alt) - set("ACGT-") or "-" in (alt if ref == "-" else ref):
                    raise ValueError
                key = chrom if chrom in genome else "chr" + chrom
                seq = genome[key]
                if not 1 <= start <= end <= len(seq) or end != start + (
                    1 if ref == "-" else len(ref) - 1
                ):
                    raise ValueError
                if ref != "-" and seq[start - 1 : end] != ref:
                    raise ValueError
                offset, ref, alt = science.anchor_maf_indel(seq, start - 1, ref, alt)
                if set(ref + alt) - set("ACGT"):
                    raise ValueError
                anchored.append(
                    {
                        "position": offset + 1,
                        "end": offset + len(ref),
                        "ref": ref,
                        "alt": alt,
                    }
                )
            except (KeyError, TypeError, ValueError, IndexError):
                anchored.append(None)
    return {"rows": anchored}
