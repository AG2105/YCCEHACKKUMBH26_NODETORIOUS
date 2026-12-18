"""Quantitative response summaries from explicitly supplied paired assays."""
from typing import Any

import numpy as np
from scipy.stats import t

from app.core.exceptions import InputTypeError


def relative_population_summary(
    control: list[float], treated: list[float],
) -> dict[str, float | None]:
    """Duration-independent paired population ratio and replicate interval."""
    for values in (control, treated):
        if not isinstance(values, list) or not values:
            raise ValueError("Paired assay replicates required")
        if any(isinstance(value, bool) or not isinstance(value, (int, float))
               for value in values):
            raise ValueError("Assay observations must be numeric")
    if len(control) != len(treated):
        raise ValueError("Paired assay observations must align")
    control, treated = np.array(control), np.array(treated)
    if (not np.isfinite(control).all() or not np.isfinite(treated).all()
            or (control <= 0).any() or (treated <= 0).any()):
        raise ValueError("Positive finite assay populations required")
    logs = np.log(treated) - np.log(control)
    mean = float(logs.mean())
    if abs(mean) > 600:
        raise ValueError("Numerically unsupported assay ratio")
    lower = upper = None
    if len(logs) > 1:
        half = float(t.ppf(.975, len(logs)-1) * logs.std(ddof=1) / np.sqrt(len(logs)))
        if abs(mean-half) > 600 or abs(mean+half) > 600:
            raise ValueError("Numerically unsupported assay uncertainty")
        lower, upper = float(np.exp(mean-half)), float(np.exp(mean+half))
    return {"ratio": float(np.exp(mean)), "lower": lower, "upper": upper,
            "meanLogRatio": mean}


def summarize(assay: dict[str, Any]) -> dict[str, float | None]:
    """Paired assay ratio, plus rates only when measured duration is supplied."""
    duration = assay.get("durationDays")
    if isinstance(duration, bool) or not isinstance(duration, (int, float)):
        raise InputTypeError("Assay duration must be numeric")
    if not np.isfinite(duration) or duration <= 0:
        raise ValueError("Assay duration must be positive and finite")
    summary = relative_population_summary(
        assay.get("controlPopulations"), assay.get("treatedPopulations"),
    )
    initial = assay.get("initialPopulation")
    growth = None
    if initial is not None:
        if (isinstance(initial, bool) or not isinstance(initial, (int, float))
                or not np.isfinite(initial) or initial <= 0):
            raise ValueError("Initial assay population must be positive and finite")
        growth = float((np.log(assay["controlPopulations"]) - np.log(initial)).mean() / duration)
    return {
        "controlGrowthRatePerDay": growth,
        "ratio": summary["ratio"], "lower": summary["lower"], "upper": summary["upper"],
        "netKillRatePerDay": -summary["meanLogRatio"] / duration,
    }


def forecast(request: dict[str, Any]) -> dict[str, Any]:
    """Require quantitative measurements and exact molecular/disease/therapy context."""
    result = request["clonalResult"]
    if result["analysisId"] != request["analysisId"]:
        raise ValueError("Analysis IDs differ")
    profile = request["profile"]
    actual_ids = {mutation["mutationId"] for mutation in profile["mutations"]}
    clones = {clone["cloneId"]: clone for clone in result["clones"]}
    if any(not set(clone["mutationIds"]) <= actual_ids for clone in clones.values()):
        raise ValueError("Clone mutations absent from profile")
    samples = profile["sampleMetadata"]
    assays = samples[0]["metadata"].get("quantitativeResponseAssays", []) if len(samples) == 1 else []
    if not isinstance(assays, list):
        raise InputTypeError("Assay configuration must be an array")
    evidence = {entry["evidenceId"]: entry for entry in request["clinicalEvidence"]}
    if len(evidence) != len(request["clinicalEvidence"]):
        raise ValueError("Duplicate evidence IDs")
    by_pair = {}
    drugs = list(dict.fromkeys(request["drugIds"]))
    for assay in assays:
        if not isinstance(assay, dict):
            raise InputTypeError("Assay must be an object")
        pair = assay.get("cloneId"), assay.get("drugId")
        if (not all(isinstance(value, str) for value in pair)
                or pair[0] not in clones or pair[1] not in drugs or pair in by_pair):
            raise ValueError("Unknown or duplicate clone-drug assay")
        by_pair[pair] = assay
    rows = []
    for clone in clones.values():
        for drug in drugs:
            row = {
                "cloneId": clone["cloneId"], "drugId": drug, "status": "UNKNOWN",
                "score": None, "metricDefinition": "Not estimated: no matching quantitative assay",
                "uncertainty": None, "supportingEvidenceIds": [],
            }
            assay = by_pair.get((clone["cloneId"], drug))
            if assay is not None:
                summary = summarize(assay)
                source_ids = assay.get("evidenceIds", [])
                if (not isinstance(source_ids, list) or not source_ids
                        or any(not isinstance(key, str) or key not in evidence for key in source_ids)):
                    raise ValueError("Assay evidence references must resolve")
                cancer = samples[0]["cancerType"]
                matched = []
                for source_id in dict.fromkeys(source_ids):
                    entry = evidence[source_id]
                    mutation_ids = set(entry["molecularProfile"]["mutationIds"])
                    if (cancer is not None and entry["cancerType"] == cancer
                            and drug in entry["therapyIds"]
                            and mutation_ids and mutation_ids <= set(clone["mutationIds"])
                            and entry["publicationIds"] and entry["datasetVersion"] is not None):
                        matched.append(source_id)
                if len(matched) == len(set(source_ids)):
                    row.update(
                        status="SUPPORTED", score=summary["ratio"],
                        metricDefinition=(
                            f"Paired geometric mean treated/control population ratio at "
                            f"{assay['durationDays']} days; assay measurement, not resistance probability"
                        ),
                        supportingEvidenceIds=matched,
                        uncertainty={
                            "method": "Paired log-ratio Student-t replicate interval",
                            "lower": summary["lower"], "upper": summary["upper"],
                            "confidenceLevel": .95 if summary["lower"] is not None else None,
                            "notes": ["Conditional on supplied paired assay observations",
                                      "No clinical response probability inferred"],
                        },
                    )
                else:
                    row["status"] = "UNSUPPORTED"
                    row["metricDefinition"] = "Supplied assay lacks exact molecular/disease/source context"
            rows.append(row)
    return {
        "schemaVersion": "1.0.0", "analysisId": request["analysisId"],
        "relationships": rows, "modelVersion": "paired-assay-ratio-v1",
        "assumptions": [
            "Only caller-supplied quantitative assays are summarized",
            "No sensitivity or resistance inferred from narrative evidence",
            "Assay source data are caller supplied and not independently verified",
            "Measured population ratios are not clinical resistance probabilities",
        ],
        "warnings": [{"code": "ASSAY_SCOPE",
                      "message": "Absent measurements or unmatched context have null scores"}],
    }
