import json
from copy import deepcopy
from pathlib import Path

import numpy as np
import pytest
from app.services.clonal_simulation import simulate
from app.services.contract_validation import helper, validate

FIXTURES = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def scenario():
    request = json.loads((FIXTURES / "SimulationRequest.valid.json").read_text())
    request["timePoints"] = [0, 1, 2, 3, 4]
    request["scenarioConfiguration"] = {
        "parameterProvenance": "hypothetical",
        "netGrowthRatesPerDay": {"synthetic-c1": .1, "synthetic-c2": .2},
        "drugKillRatesPerDay": {"synthetic:drug1": {
            "synthetic-c1": .3, "synthetic-c2": 0,
        }},
    }
    request["hypotheticalTherapySchedule"] = [{
        "drugId": "synthetic:drug1", "startTime": 1, "endTime": 3,
        "exposure": None, "exposureUnit": None,
    }]
    return request


def test_piecewise_ode_matches_analytic_and_contract():
    request = scenario()
    validate("SimulationRequest", request)
    result = simulate(request)
    validate("SimulationResult", result)
    t = np.array(request["timePoints"])
    therapy = np.clip(t - 1, 0, 2)
    expected = np.array([.6 * np.exp(.1*t - .3*therapy), .3 * np.exp(.2*t)])
    actual = np.array([row["values"] for row in result["populationTrajectories"]])
    np.testing.assert_allclose(actual, expected, rtol=1e-7)
    np.testing.assert_allclose(result["totalTumourBurden"], expected.sum(axis=0))
    control = result["simulatedControl"]
    untreated = np.array([.6 * np.exp(.1*t), .3 * np.exp(.2*t)])
    np.testing.assert_allclose([row["values"] for row in control["populationTrajectories"]], untreated, rtol=1e-7)
    np.testing.assert_allclose(control["totalTumourBurden"], untreated.sum(axis=0), rtol=1e-7)
    assert [row["name"] for row in control["modelParameters"]] == ["growth:synthetic-c1", "growth:synthetic-c2"]
    assert result["uncertainty"] is None


def test_control_uses_the_same_grid_and_clone_order():
    request = scenario()
    request["hypotheticalTherapySchedule"] = []
    request["scenarioConfiguration"]["drugKillRatesPerDay"] = {}
    result = simulate(request)
    assert result["simulatedControl"]["populationTrajectories"] == result["populationTrajectories"]
    bad = deepcopy(result)
    bad["simulatedControl"]["populationTrajectories"] = list(reversed(bad["simulatedControl"]["populationTrajectories"]))
    assert any("Control trajectories" in error for error in helper().validate_contract("SimulationResult", bad))


@pytest.mark.parametrize("change", [
    {"timeUnit": "hours"}, {"timePoints": [0, 0, 1]},
    {"timePoints": [1, 2]}, {"scenarioConfiguration": {}},
])
def test_invalid_scenarios(change):
    request = scenario() | change
    with pytest.raises(ValueError):
        simulate(request)


def test_reject_overlapping_prevalences():
    request = scenario()
    request["clonalResult"]["clones"][0]["exclusivePopulationFraction"] = None
    with pytest.raises(ValueError):
        simulate(request)


def test_reject_duplicate_drug_interval():
    request = scenario()
    request["hypotheticalTherapySchedule"] *= 2
    with pytest.raises(ValueError):
        simulate(request)


def test_zero_population_stays_zero():
    request = scenario()
    request["clonalResult"]["clones"][0]["exclusivePopulationFraction"] = 0
    result = simulate(request)
    assert result["populationTrajectories"][0]["values"] == [0] * 5


def test_rotation_order_invariant_for_independent_exponentials():
    request = scenario()
    shifted = deepcopy(request)
    shifted["hypotheticalTherapySchedule"][0].update(startTime=0, endTime=2)
    first, second = simulate(request), simulate(shifted)
    assert first["totalTumourBurden"][-1] == pytest.approx(second["totalTumourBurden"][-1])
    assert first["totalTumourBurden"][1] != second["totalTumourBurden"][1]


def test_reject_non_numeric_growth():
    request = scenario()
    request["scenarioConfiguration"]["netGrowthRatesPerDay"]["synthetic-c1"] = "0.1"
    with pytest.raises(ValueError):
        simulate(request)


def test_reject_dose_claims_without_dose_model():
    request = scenario()
    request["hypotheticalTherapySchedule"][0]["exposure"] = 2
    with pytest.raises(ValueError):
        simulate(request)
