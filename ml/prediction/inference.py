"""Offline METABRIC panel inference. Contributions are additive log-odds terms."""

import hashlib
import json
from functools import lru_cache
from math import fsum
from pathlib import Path

from scipy.special import expit

from contracts.python.validate import validate_contract

from .annotations import details
from .baseline import export

MODEL = Path(__file__).with_name("panel-0.1.0.json")
DIGEST = "3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d"
DOMAIN = {
    "tissue": "breast",
    "sampleType": "Primary",
    "assembly": "GRCh37",
    "panel": "METABRIC_173",
}


@lru_cache(maxsize=1)
def _cached(raw, expected):
    """Cache only verified immutable bytes. A changed artifact or pin misses."""
    if hashlib.sha256(raw).hexdigest() == expected:
        return raw
    # Preserve acceptance of equivalent pretty-printing and Windows line endings.
    model = json.loads(raw)
    encoded = (
        json.dumps(model, sort_keys=True, indent=2, allow_nan=False) + "\n"
    ).encode()
    if hashlib.sha256(encoded).hexdigest() != expected:
        raise ValueError("Frozen panel artifact failed integrity check")
    return raw


def load_model():
    return json.loads(_cached(MODEL.read_bytes(), DIGEST))


def inspect_coefficients():
    model = load_model()
    terms = [
        {"gene": g, "coefficient": b, "trainingPositiveCount": n}
        for g, b, n in zip(
            model["features"],
            model["coefficients"],
            model["trainingCounts"],
            strict=True,
        )
    ]
    return {
        "modelVersion": model["modelVersion"],
        "intercept": model["intercept"],
        "threshold": model["threshold"],
        "units": "Basal log odds per binary indicator",
        "coefficients": sorted(
            terms, key=lambda r: (-abs(r["coefficient"]), r["gene"])
        ),
    }


def template():
    model = load_model()
    return {
        "analysisId": "",
        "featureSchemaVersion": model["featureSchemaVersion"],
        **dict.fromkeys(DOMAIN),
        "features": dict.fromkeys(model["features"]),
    }


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate field: {key}")
        result[key] = value
    return result


class IncompleteRecord(ValueError):
    def __init__(self, missing):
        super().__init__("Incomplete feature record. No probability computed.")
        self.warnings = [{"code": "MISSING_FEATURES", "message": ", ".join(missing)}]


def _score(record):
    model = load_model()
    if not isinstance(record, dict) or set(record) - {
        "analysisId",
        "featureSchemaVersion",
        "features",
        *DOMAIN,
    }:
        raise ValueError("Expected one record with supported fields")
    if (
        not isinstance(record.get("analysisId"), str)
        or not record["analysisId"].strip()
    ):
        raise ValueError("Nonempty analysisId required")
    if record.get("featureSchemaVersion") != model["featureSchemaVersion"]:
        raise ValueError("Incompatible feature schema")
    calls = record.get("features")
    genes = model["features"]
    if not isinstance(calls, dict) or calls.keys() - set(genes):
        raise ValueError("Expected exact panel symbols only")
    missing = [g for g in genes if calls.get(g) is None]
    if missing:
        raise IncompleteRecord(missing)
    if any(type(x) is not int or x not in (0, 1) for x in calls.values()):
        raise ValueError("Each mutation indicator must be integer 0 or 1")
    warnings = []
    for field, expected in DOMAIN.items():
        value = record.get(field)
        if value is None or value == "":
            warnings.append(
                {
                    "code": "UNVERIFIED_CONTEXT",
                    "message": f"Missing {field}. Expected {expected}.",
                }
            )
        elif not isinstance(value, str):
            raise ValueError(f"Invalid {field}")
        elif value != expected:
            warnings.append(
                {
                    "code": "OUT_OF_DOMAIN",
                    "message": f"{field} differs from {expected}. Score unsupported.",
                }
            )
    active = [g for g in genes if calls[g]]
    if not active:
        warnings.append(
            {
                "code": "ALL_ZERO",
                "message": "Confirm sequencing and callability. No retained events.",
            }
        )
    if len(active) > model["maxBurden"]:
        warnings.append(
            {"code": "OUT_OF_DOMAIN", "message": "Gene count exceeds training maximum."}
        )
    unseen = [
        g
        for g, n in zip(genes, model["trainingCounts"], strict=True)
        if not n and calls[g]
    ]
    if unseen:
        warnings.append({"code": "UNSEEN_MUTATION", "message": ", ".join(unseen)})
    terms = [
        {
            "featureId": g,
            "value": b,
            "method": "binary indicator times coefficient (Basal log odds)",
        }
        for g, b in zip(genes, model["coefficients"], strict=True)
        if calls[g]
    ]
    logit = fsum([model["intercept"], *(t["value"] for t in terms)])
    return model, terms, logit, warnings


def predict(record):
    model, terms, logit, warnings = _score(record)
    output = export(
        record["analysisId"], model["modelId"], float(expit(logit)), model["threshold"]
    )
    if (
        output["modelVersion"] != model["modelVersion"]
        or output["featureSchemaVersion"] != model["featureSchemaVersion"]
    ):
        raise ValueError("Export and frozen model versions disagree")
    output["warnings"].extend(warnings)
    output["featureContributions"] = terms
    if validate_contract("PredictionResult", output):
        raise ValueError("Invalid PredictionResult")
    return output


def explain(record):
    """Phase 4 interface. Absent indicators contribute zero. No intervention semantics."""
    model, terms, logit, warnings = _score(record)
    return {
        **details(model, record, logit, warnings),
        "analysisId": record["analysisId"],
        "modelVersion": model["modelVersion"],
        "artifactSHA256": DIGEST,
        "intercept": model["intercept"],
        "terms": terms,
        "basalLogOdds": logit,
        "basalProbability": float(expit(logit)),
        "threshold": model["threshold"],
        "warnings": warnings,
        "interpretation": "Model arithmetic only. No biological causality or clinical interpretation.",
    }
