"""Explicit compatibility route for the frozen METABRIC 0.1.0 artifact."""

from app.services.contract_validation import validate
from app.services.signature_adapter import reference
from app.services.tumor_research_adapter import annotated_rows, profile_metadata
from ml.prediction import maf_inference as eligible
from ml.prediction.counterfactual import counterfactual
from ml.prediction.inference import DOMAIN, load_model, predict
from ml.signatures.fasta_index import indexed_fasta


def build_panel_record(profile_request, overrides=None):
    profile = profile_request["profile"]
    metadata, build, _ = profile_metadata(profile)
    if (
        profile["sourceFiles"][0]["format"] != "MAF"
        or metadata.sequencing_type != "PANEL"
        or any(m["filters"] and m["filters"] != ["PASS"] for m in profile["mutations"])
    ):
        raise ValueError("Verified METABRIC_173 panel MAF required")
    artifact, approved, aliases = eligible._resources()
    evidence = eligible.SampleEvidence(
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
    model = load_model()
    required = set(model["features"]) | set(artifact["featureSpec"]["genes"])
    eligible._validate_evidence(evidence, required)
    with indexed_fasta(reference(build)) as genome:

        def bases(chrom, start, end):
            key = chrom if chrom in genome else "chr" + chrom
            return genome[key][start - 1 : end]

        _, _, _, _, _, active, _, _ = eligible._collect(
            annotated_rows(profile),
            artifact,
            approved,
            aliases,
            reference_bases=bases,
        )
    features = {gene: int(gene in active) for gene in model["features"]}
    if overrides:
        if set(overrides) - features.keys() or any(
            type(v) is not int or v not in (0, 1) for v in overrides.values()
        ):
            raise ValueError("Invalid research feature override")
        features.update(overrides)
    return {
        "analysisId": profile_request["analysisId"],
        "featureSchemaVersion": model["featureSchemaVersion"],
        **DOMAIN,
        "features": features,
    }


def run_prediction(profile_request):
    validate("ProfileAnalysisRequest", profile_request)
    return predict(build_panel_record(profile_request))


def run_counterfactual(payload):
    profile_request = {
        "schemaVersion": "1.0.0",
        "analysisId": payload["analysisId"],
        "profile": payload["profile"],
    }
    validate("ProfileAnalysisRequest", profile_request)
    record = build_panel_record(
        profile_request, overrides=payload.get("featureOverrides")
    )
    return counterfactual(
        record,
        max_edits=int(payload.get("maxEdits", 3)),
        candidates=payload.get("candidates"),
        immutable=payload.get("immutable") or (),
    )
