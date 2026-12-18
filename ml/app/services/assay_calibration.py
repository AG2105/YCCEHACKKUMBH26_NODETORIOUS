"""Derive conditional growth/kill rates from traceable quantitative assays."""
from copy import deepcopy
from typing import Any

from app.core.exceptions import InputTypeError, ResourceUnavailable
from app.engines.resistance.assays import forecast, summarize
from app.services.contract_validation import validate


def calibrated_simulation(request: dict[str, Any], operation) -> dict[str, Any]:
    config = request["scenarioConfiguration"]
    calibration = config.get("assayCalibration")
    if not isinstance(calibration, dict):
        raise InputTypeError("Assay calibration configuration required")
    source = calibration.get("resistanceRequest")
    if not isinstance(source, dict):
        raise InputTypeError("Canonical resistance request required")
    validate("ResistanceRequest", source)
    if (source["analysisId"] != request["analysisId"]
            or source["clonalResult"]["clones"] != request["clonalResult"]["clones"]):
        raise ValueError("Calibration analysis and clone assignments must match simulation")
    if any(key in config for key in (
        "netGrowthRatesPerDay", "drugKillRatesPerDay", "uncertainty",
        "transitionRatesPerDay", "carryingCapacity",
    )):
        raise ValueError("Do not override measured rates or add hypothetical dynamics in assay mode")
    measured = forecast(source)
    if request["resistanceResult"] != measured:
        raise ValueError("Simulation resistance result must match quantitative calibration")
    support = {
        (row["cloneId"], row["drugId"]): row["status"]
        for row in measured["relationships"]
    }
    baseline = calibration.get("baselineDrugId")
    ids = [clone["cloneId"] for clone in request["clonalResult"]["clones"]]
    drugs = {phase["drugId"] for phase in request["hypotheticalTherapySchedule"]}
    if len(source["profile"]["sampleMetadata"]) != 1:
        raise ValueError("Single-sample assay calibration required")
    assays = source["profile"]["sampleMetadata"][0]["metadata"].get(
        "quantitativeResponseAssays", []
    )
    by_pair = {(item["cloneId"], item["drugId"]): item for item in assays}
    growth, effects, citations = {}, {}, set()
    for clone in ids:
        pair = clone, baseline
        if support.get(pair) != "SUPPORTED":
            raise ResourceUnavailable("Matched baseline control assay required for every clone")
        summary = summarize(by_pair[pair])
        if summary["controlGrowthRatePerDay"] is None:
            raise ResourceUnavailable("Explicit initial assay population required")
        growth[clone] = summary["controlGrowthRatePerDay"]
    for drug in drugs:
        effects[drug] = {}
        for clone in ids:
            pair = clone, drug
            if support.get(pair) != "SUPPORTED":
                raise ResourceUnavailable("Matched assay required for every scheduled clone-drug pair")
            rate = summarize(by_pair[pair])["netKillRatePerDay"]
            if rate < 0:
                raise ValueError("Assay shows stimulation; nonnegative kill model is inapplicable")
            effects[drug][clone] = rate
            citations.update(by_pair[pair]["evidenceIds"])
    for clone in ids:
        citations.update(by_pair[clone, baseline]["evidenceIds"])
    converted = deepcopy(request)
    converted["scenarioConfiguration"] = {
        "parameterProvenance": "hypothetical",
        "netGrowthRatesPerDay": growth,
        "drugKillRatesPerDay": effects,
    }
    result = operation(converted)
    result["scenarioConfiguration"] = config
    result["assumptions"] = [
        "Exponential growth and constant treatment effects extrapolated from paired assays",
        "Assay measurements supplied by caller; no clinical response calibration",
        "No pharmacokinetics, acquired mutation or population interaction in assay mode",
        "Total burden sums modeled populations only; omitted populations are excluded",
        "Rate evidence IDs: " + ", ".join(sorted(citations)),
    ]
    result["warnings"] = [{
        "code": "ASSAY_EXTRAPOLATION",
        "message": "Ex vivo paired-assay rates are not validated in vivo treatment forecasts",
    }]
    return result
