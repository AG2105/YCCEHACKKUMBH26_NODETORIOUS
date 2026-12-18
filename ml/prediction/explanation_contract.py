"""Time and validate the existing explainability ModuleResult projection."""

from datetime import UTC, datetime

from contracts.python.validate import validate_contract

from .inference import explain


def explain_with_contract(record):
    start = datetime.now(UTC)
    result = explain(record)
    end = datetime.now(UTC)
    annotations = result["annotations"]
    sources = [
        {
            "database": s["database"],
            "datasetVersion": s["datasetVersion"],
            "recordId": "sha256:" + s["sha256"],
            "retrievedAt": s["retrievedAt"],
            "url": s["url"],
        }
        for s in (annotations["sources"] if annotations else [])
    ]
    warnings = [
        *result["warnings"],
        {
            "code": "DETAILS_IN_REPORT",
            "message": "See detailed report for intercept, scores, all indicators, ranks and pathway annotations.",
        },
    ]
    payload = {
        "schemaVersion": "1.0.0",
        "analysisId": result["analysisId"],
        "module": "explainability",
        "moduleVersion": "1.0.0",
        "status": "COMPLETED",
        "startedAt": start.isoformat(),
        "completedAt": end.isoformat(),
        "durationMs": int((end - start).total_seconds() * 1000),
        "warnings": warnings,
        "errors": [],
        "data": {
            "method": "Exact binary logistic terms in Basal log odds",
            "featureContributions": result["terms"],
            "warnings": warnings,
        },
        "provenance": {
            "schemaVersion": "1.0.0",
            "sources": sources,
            "softwareVersion": result["modelVersion"],
            "notes": ["Frozen panel SHA-256 " + result["artifactSHA256"]],
        },
    }
    if validate_contract("ModuleResult", payload):
        raise ValueError("Invalid explainability ModuleResult")
    return result, payload
