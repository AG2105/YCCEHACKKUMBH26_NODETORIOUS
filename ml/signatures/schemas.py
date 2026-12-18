from .sbs96 import LABELS


def obj(**fields):
    return {"type": "object", "properties": fields, "required": list(fields)}


def vector(kind):
    return {**obj(**{k: {"type": kind, "minimum": 0} for k in LABELS}),
            "additionalProperties": False}


string = {"type": "string"}
count = {"type": "integer", "minimum": 0}
positive = {"type": "number", "minimum": 0}
fraction = {**positive, "maximum": 1}
records = {"type": "array", "items": {"type": "object"}}
SCHEMA = obj(
    sampleId=string, genomeBuild={"enum": ["GRCh37", "GRCh38"]},
    referenceVersion=string, sha256=string, modelVersion=string, mutationCount=count,
    sbs96=vector("integer"),
    signatures={"type": "array", "minItems": 1, "items": obj(
        signatureId=string, exposure=fraction, attributedMutationCount=positive)},
    reconstruction=obj(error=positive, cosineSimilarity={"anyOf": [fraction, {"type": "null"}]},
                       sbs96=vector("number")),
    qualityWarnings={"type": "array", "items": string},
    audit=obj(accepted=records, rejected=records, nonSBS=records,
              acceptedCount=count, rejectedCount=count, nonSBSCount=count))


def signature_result(result, analysis_id):
    from contracts.python.validate import validate_contract

    from .decomposition import ACTIVE

    weights = result["signatures"]
    reconstruction = result["reconstruction"]
    payload = {
        "schemaVersion": "1.0.0", "analysisId": analysis_id, "sbs96Spectrum": result["sbs96"],
        "indelSpectrum": [], "uncertainty": None,
        "detectedSignatureIds": [s["signatureId"] for s in weights if s["exposure"] >= ACTIVE],
        "signatureWeights": [{"signatureId": s["signatureId"], "weight": s["exposure"], "unit": "fraction"}
                          for s in weights],
        "reconstructedSpectrum": reconstruction["sbs96"],
        "reconstructionError": {"metric": "L2", "value": reconstruction["error"]},
        "referenceSignatureVersion": f"{result['referenceVersion']}_{result['genomeBuild']}_genome",
        "modelVersion": result["modelVersion"],
        "warnings": [{"code": "SBS_ONLY", "message": "Indel catalogue and uncertainty not estimated."},
                  *[{"code": "SBS_QUALITY", "message": w} for w in result["qualityWarnings"]]]}
    if validate_contract("SignatureResult", payload):
        raise ValueError("Canonical SignatureResult validation failed")
    return payload
