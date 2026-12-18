"""Reproducible sensitivity analysis over explicit hypothetical rate ranges."""
from copy import deepcopy
from typing import Any

import numpy as np

from app.core.exceptions import InputTypeError


def ensemble(request: dict[str, Any], operation, *, nominal_operation=None) -> dict[str, Any]:
    config = request["scenarioConfiguration"]
    specification = config.get("uncertainty")
    if not isinstance(specification, dict):
        raise InputTypeError("Uncertainty configuration must be an object")
    draws, seed = specification.get("draws"), specification.get("seed", 42)
    ranges = specification.get("ranges")
    if (isinstance(draws, bool) or not isinstance(draws, int) or not 2 <= draws <= 64
            or isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed < 2**32
            or not isinstance(ranges, list) or not ranges):
        raise ValueError("Specify 2..64 draws, seed and a nonempty rate-range array")
    rng = np.random.default_rng(seed)
    baseline_request = deepcopy(request)
    baseline_request["scenarioConfiguration"].pop("uncertainty")
    result = (nominal_operation or operation)(baseline_request)
    checked = []
    keys = set()
    for item in ranges:
        if not isinstance(item, dict) or item.get("kind") not in ("growth", "kill"):
            raise ValueError("Uncertainty ranges support growth and kill rates")
        clone_id, drug_id = item.get("cloneId"), item.get("drugId")
        if not isinstance(clone_id, str) or (drug_id is not None and not isinstance(drug_id, str)):
            raise ValueError("Parameter identifiers must be strings")
        key = item["kind"], clone_id, drug_id
        if key in keys:
            raise ValueError("Duplicate parameter range")
        keys.add(key)
        if item["kind"] == "growth":
            base = config["netGrowthRatesPerDay"]
        else:
            if drug_id not in config["drugKillRatesPerDay"]:
                raise ValueError("Unknown uncertain drug")
            base = config["drugKillRatesPerDay"][drug_id]
        if clone_id not in base:
            raise ValueError("Unknown uncertain clone")
        low, high = item.get("lower"), item.get("upper")
        if any(isinstance(v, bool) or not isinstance(v, (int, float))
               or not np.isfinite(v) for v in (low, high)):
            raise ValueError("Finite numeric bounds required")
        if not low <= base[clone_id] <= high or low == high:
            raise ValueError("Bounds must include the nominal parameter with positive width")
        if low < (-10 if item["kind"] == "growth" else 0) or high > 10:
            raise ValueError("Rate bounds exceed supported range")
        checked.append((item, low, high))
    finals = []
    for _ in range(draws):
        sampled = deepcopy(baseline_request)
        target = sampled["scenarioConfiguration"]
        for item, low, high in checked:
            mapping = (target["netGrowthRatesPerDay"] if item["kind"] == "growth"
                       else target["drugKillRatesPerDay"][item["drugId"]])
            mapping[item["cloneId"]] = float(rng.uniform(low, high))
        finals.append(operation(sampled)["totalTumourBurden"][-1])
    result["scenarioConfiguration"] = config
    result["uncertainty"] = {
        "method": "Independent uniform parameter-range sensitivity Monte Carlo",
        "lower": float(np.quantile(finals, .025)),
        "upper": float(np.quantile(finals, .975)),
        "confidenceLevel": None,
        "notes": [f"Final total burden sensitivity over {draws} draws; seed {seed}",
                  "These are scenario quantiles, not calibrated predictive confidence intervals"],
    }
    return result
