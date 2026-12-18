"""Exact minimum-cardinality threshold crossings for the frozen additive model."""

from math import fsum

from scipy.special import expit

from contracts.python.validate import validate_contract

from .annotations import NOTICE
from .inference import DIGEST, _score


def _restricted(names, genes):
    if names is None:
        return set(genes)
    if not isinstance(names, (list, tuple, set, frozenset)) or any(
        not isinstance(g, str) or g not in genes for g in names
    ):
        raise ValueError("Restrictions must contain exact panel symbols")
    return set(names)


def _search(model, calls, allowed, limit, baseline_basal):
    # For fixed numbers of additions and removals, each direction is separable.
    # Include unfavorable removals because they may free capacity at the burden cap.
    direction = -1 if baseline_basal else 1
    weights = dict(zip(model["features"], model["coefficients"], strict=True))
    flips = [[], []]
    for g in allowed:
        delta = weights[g] * (1 - 2 * calls[g])
        flips[calls[g]].append((-direction * delta, g))
    add, remove = ([g for _, g in sorted(group)] for group in flips)
    active = {g for g in calls if calls[g]}
    for edits in range(1, min(limit, len(allowed)) + 1):
        solutions = []
        for a in range(max(0, edits - len(remove)), min(edits, len(add)) + 1):
            r = edits - a
            if len(active) + a - r > model["maxBurden"]:
                continue
            changed = sorted(add[:a] + remove[:r])
            hypothetical = active.symmetric_difference(changed)
            z = fsum([model["intercept"], *(weights[g] for g in sorted(hypothetical))])
            if (expit(z) >= model["threshold"]) != baseline_basal:
                solutions.append((-direction * z, changed))
        if solutions:
            return min(solutions)[1]
    return []


def _state(model, calls, z):
    p = float(expit(z))
    return {
        "features": {g: calls[g] for g in model["features"]},
        "basalProbability": p,
        "basalLogOdds": z,
        "predictedClass": "Basal" if p >= model["threshold"] else "Other",
    }


def counterfactual(record, *, max_edits=3, candidates=None, immutable=()):
    model, _, logit, warnings = _score(record)
    genes = model["features"]
    if type(max_edits) is not int or not 0 <= max_edits <= len(genes):
        raise ValueError("max_edits must be an integer from 0 through 168")
    allowed = _restricted(candidates, genes) - _restricted(immutable, genes)
    unsupported = {
        g for g, n in zip(genes, model["trainingCounts"], strict=True) if n == 0
    }
    allowed -= unsupported
    original = _state(model, record["features"], logit)
    blocked = any(w["code"] != "ALL_ZERO" for w in warnings)
    warnings.append({"code": "RESEARCH_ONLY", "message": NOTICE})
    changed = (
        []
        if blocked
        else _search(
            model,
            original["features"],
            allowed,
            max_edits,
            original["predictedClass"] == "Basal",
        )
    )
    changes = [
        {
            "featureId": g,
            "from": original["features"][g],
            "to": 1 - original["features"][g],
        }
        for g in changed
    ]
    hypothetical = None
    delta = None
    if changes:
        calls = original["features"].copy()
        for edit in changes:
            calls[edit["featureId"]] = edit["to"]
        _, _, z, extra = _score({**record, "features": calls})
        hypothetical = _state(model, calls, z)
        delta = z - logit
        if hypothetical["predictedClass"] == original["predictedClass"]:
            raise ValueError("Counterfactual failed frozen classifier verification")
        warnings.extend(extra)
        status = "crossed"
    elif blocked:
        status = "unsupported"
        warnings.append(
            {
                "code": "SEARCH_BLOCKED",
                "message": "Confirm in-domain assay, tissue, assembly, sample type and training support before search.",
            }
        )
    else:
        status = "no_solution"
        warnings.append(
            {"code": "NO_SOLUTION", "message": "No crossing within permitted edits."}
        )
    contract = {
        "schemaVersion": "1.0.0",
        "analysisId": record["analysisId"],
        "researchOnly": True,
        "candidateChanges": changes,
        "modelVersion": model["modelVersion"],
        "assumptions": [
            NOTICE,
            "Fixed threshold and binary indicators. See detailed report for bounds, status and scores.",
        ],
        "warnings": warnings,
    }
    if validate_contract("CounterfactualResult", contract):
        raise ValueError("Invalid CounterfactualResult")
    return {
        "analysisId": record["analysisId"],
        "modelVersion": model["modelVersion"],
        "researchOnly": True,
        "artifactSHA256": DIGEST,
        "featureSchemaVersion": model["featureSchemaVersion"],
        "status": status,
        "threshold": model["threshold"],
        "maxEdits": max_edits,
        "allowedGenes": sorted(allowed),
        "maxBurden": model["maxBurden"],
        "original": original,
        "hypothetical": hypothetical,
        "changedGenes": changed,
        "edits": changes,
        "editCount": len(changes),
        "logOddsChange": delta,
        "thresholdCrossed": bool(changes),
        "warnings": warnings,
        "contract": contract,
    }
