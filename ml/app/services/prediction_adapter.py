"""Adapter connecting ProfileAnalysisRequest to the frozen METABRIC prediction & counterfactual engines."""

from app.services.contract_validation import validate
from ml.prediction.counterfactual import counterfactual
from ml.prediction.inference import DOMAIN, load_model, predict


def build_panel_record(profile_request, overrides=None):
    profile = profile_request["profile"]
    model = load_model()
    panel_genes = set(model["features"])

    active = set()
    for mut in profile.get("mutations", []):
        gene = (mut.get("gene") or "").strip().upper()
        if gene in panel_genes:
            active.add(gene)

    if overrides:
        for gene, val in overrides.items():
            sym = str(gene).strip().upper()
            if sym in panel_genes:
                if int(val) == 1:
                    active.add(sym)
                else:
                    active.discard(sym)

    meta = (profile.get("sampleMetadata") or [{}])[0]
    features = {g: (1 if g in active else 0) for g in model["features"]}

    return {
        "analysisId": profile_request["analysisId"],
        "featureSchemaVersion": model["featureSchemaVersion"],
        "tissue": meta.get("cancerType") or meta.get("tissue") or DOMAIN["tissue"],
        "sampleType": meta.get("sampleType") or DOMAIN["sampleType"],
        "assembly": meta.get("genomeBuild") or DOMAIN["assembly"],
        "panel": meta.get("panel") or DOMAIN["panel"],
        "features": features,
    }


def run_prediction(profile_request):
    validate("ProfileAnalysisRequest", profile_request)
    record = build_panel_record(profile_request)
    return predict(record)


def run_counterfactual(payload):
    profile_request = {
        "schemaVersion": "1.0.0",
        "analysisId": payload["analysisId"],
        "profile": payload["profile"],
    }
    validate("ProfileAnalysisRequest", profile_request)
    record = build_panel_record(profile_request, overrides=payload.get("featureOverrides"))
    max_edits = int(payload.get("maxEdits", 3))
    candidates = payload.get("candidates")
    immutable = payload.get("immutable") or ()
    return counterfactual(
        record,
        max_edits=max_edits,
        candidates=candidates,
        immutable=immutable,
    )
