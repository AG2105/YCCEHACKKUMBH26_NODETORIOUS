"""Canonical, explicitly hypothetical independent-population simulation."""
import itertools
from functools import partial
from typing import Any
from uuid import uuid4

import numpy as np
from scipy.integrate import solve_ivp

from app.core.exceptions import InputTypeError
from app.engines.resistance.evolution import configuration, integrate_phase


def simulate(request: dict[str, Any]) -> dict[str, Any]:
    return _simulate(request, include_control=True)


def _simulate(request: dict[str, Any], *, include_control: bool = False) -> dict[str, Any]:
    config = request["scenarioConfiguration"]
    if config.get("parameterProvenance") == "assay-derived":
        from app.services.assay_calibration import calibrated_simulation
        return calibrated_simulation(request, partial(_simulate, include_control=include_control))
    if "uncertainty" in config:
        from app.services.simulation_uncertainty import ensemble
        return ensemble(request, _simulate, nominal_operation=partial(_simulate, include_control=include_control))
    if request["timeUnit"] != "days":
        raise ValueError("Baseline requires day units")
    if any(request["analysisId"] != request[key]["analysisId"]
           for key in ("clonalResult", "resistanceResult")):
        raise ValueError("Analysis IDs differ")
    config = request["scenarioConfiguration"]
    if config.get("parameterProvenance") != "hypothetical":
        raise ValueError("Baseline accepts explicitly hypothetical parameters only")
    clones = request["clonalResult"]["clones"]
    ids = [clone["cloneId"] for clone in clones]
    if not ids:
        raise ValueError("No populations")
    fractions = [clone["exclusivePopulationFraction"] for clone in clones]
    if any(value is None for value in fractions):
        raise ValueError("Explicit exclusive population fractions required")
    initial = np.array(fractions)
    if not 0 < initial.sum() <= 1 + 1e-6:
        raise ValueError("Initial population mass must be in (0,1]")
    times = np.asarray(request["timePoints"], dtype=float)
    if (len(times) < 2 or len(times) > 10001 or times[0] != 0
            or (np.diff(times) <= 0).any() or times[-1] > 3650):
        raise ValueError("Require increasing day grid starting at zero, horizon <=3650")
    growth = config.get("netGrowthRatesPerDay", {})
    effects = config.get("drugKillRatesPerDay", {})
    if not isinstance(growth, dict) or not isinstance(effects, dict):
        raise InputTypeError("Rate maps must be objects")
    if set(growth) != set(ids):
        raise ValueError("Explicit growth rates required for each clone")
    schedule = request["hypotheticalTherapySchedule"]
    drugs = {phase["drugId"] for phase in schedule}
    if set(effects) != drugs:
        raise ValueError("Explicit kill-rate maps must match schedule drugs")
    if any(isinstance(value, bool) or not isinstance(value, (int, float))
           for value in growth.values()):
        raise ValueError("Growth rates must be numeric")
    rates = np.asarray([growth[key] for key in ids], dtype=float)
    if not np.isfinite(rates).all() or (np.abs(rates) > 10).any():
        raise ValueError("Invalid growth rates")
    kills = {}
    for drug in drugs:
        if not isinstance(effects[drug], dict) or set(effects[drug]) != set(ids):
            raise ValueError("Kill rate required for each clone")
        if any(isinstance(value, bool) or not isinstance(value, (int, float))
               for value in effects[drug].values()):
            raise ValueError("Kill rates must be numeric")
        kills[drug] = np.asarray([effects[drug][key] for key in ids], dtype=float)
        if not np.isfinite(kills[drug]).all() or (kills[drug] < 0).any():
            raise ValueError("Kill rates must be finite and nonnegative")
        if (kills[drug] > 10).any():
            raise ValueError("Kill rates exceed numerical range")
    intervals = {}
    for phase in schedule:
        start, end = phase["startTime"], phase["endTime"]
        if not 0 <= start < end <= times[-1]:
            raise ValueError("Therapy intervals must be positive and within horizon")
        if phase["exposure"] is not None or phase["exposureUnit"] is not None:
            raise ValueError("Dose response unavailable; supply null exposure and unit")
        prior = intervals.setdefault(phase["drugId"], [])
        if any(start < other_end and end > other_start for other_start, other_end in prior):
            raise ValueError("Overlapping intervals for the same drug")
        prior.append((start, end))
    boundaries = sorted({0.0, float(times[-1])} | {
        phase[key] for phase in schedule for key in ("startTime", "endTime")
    })
    transition, capacity = configuration(config, ids)
    coupled = bool(np.any(transition)) or capacity is not None
    state = initial.copy()
    positive = initial > 0
    log_state = np.log(initial[positive])
    output = np.zeros((len(times), len(ids)))
    output[0] = initial
    for start, end in itertools.pairwise(boundaries):
        active = {phase["drugId"] for phase in schedule
                  if phase["startTime"] <= start < phase["endTime"]}
        net = rates.copy()
        for drug in active:
            net -= kills[drug]
        selected = np.where((times > start) & (times <= end))[0]
        grid = np.unique(np.r_[times[selected], end])
        if coupled:
            values = integrate_phase(
                start, end, state, grid, rates, rates-net, transition, capacity,
            )
            state = values[-1]
        else:
            derivative = net[positive].copy()
            solved = solve_ivp(
                lambda t, y, derivative=derivative: derivative, (start, end), log_state,
                t_eval=grid, atol=1e-10, rtol=1e-8,
            )
            if not solved.success or np.max(solved.y, initial=-np.inf) > 600:
                raise ValueError("Numerically unsupported trajectory")
            values = np.zeros((len(grid), len(ids)))
            values[:, positive] = np.exp(solved.y.T)
            log_state = solved.y[:, -1]
        if not np.isfinite(values).all() or (values.sum(axis=1) == 0).any():
            raise ValueError("Trajectory underflow")
        output[selected] = values[np.searchsorted(grid, times[selected])]
    parameters = [
        {"name": f"growth:{key}", "value": float(rate), "unit": "1/day"}
        for key, rate in zip(ids, rates, strict=True)
    ] + [
        {"name": f"kill:{drug}:{key}", "value": float(rate), "unit": "1/day"}
        for drug, vector in sorted(kills.items())
        for key, rate in zip(ids, vector, strict=True)
    ]
    if capacity is not None:
        parameters.append({"name": "carryingCapacity", "value": capacity,
                           "unit": "relative_burden"})
    for source, targets in config.get("transitionRatesPerDay", {}).items():
        parameters.extend(
            {"name": f"transition:{source}:{target}", "value": value, "unit": "1/day"}
            for target, value in targets.items()
        )
    result = {
        "schemaVersion": "1.0.0", "simulationId": str(uuid4()),
        "analysisId": request["analysisId"], "researchOnly": True,
        "scenarioConfiguration": config,
        "hypotheticalTherapySchedule": schedule,
        "timePoints": times.tolist(), "timeUnit": "days",
        "populationTrajectories": [
            {"cloneId": key, "values": output[:, i].tolist()} for i, key in enumerate(ids)
        ],
        "populationUnit": "relative_burden",
        "totalTumourBurden": output.sum(axis=1).tolist(),
        "modelParameters": parameters, "uncertainty": None,
        "assumptions": [
            "All rates hypothetical and caller supplied; resistance scores not used as rates",
            "Additive therapy kill rates with caller-selected exponential or logistic growth",
            "Optional explicit transition rates and carrying capacity are hypothetical inputs",
            "No pharmacokinetics or genotype-to-rate prediction",
            "Total burden sums modeled populations only; omitted populations are excluded",
        ],
        "warnings": [{"code": "HYPOTHETICAL_PARAMETERS",
                      "message": "Trajectories are conditional simulations, not drug claims"}],
    }
    if include_control:
        control = _simulate({
            **request,
            "hypotheticalTherapySchedule": [],
            "scenarioConfiguration": {**config, "drugKillRatesPerDay": {}},
        }) if schedule else result
        result["simulatedControl"] = {
            "populationTrajectories": control["populationTrajectories"],
            "totalTumourBurden": control["totalTumourBurden"],
            "modelParameters": control["modelParameters"],
            "assumptions": ["Same initial clone populations, growth and interaction parameters, and time grid with no treatment schedule"],
        }
    return result
