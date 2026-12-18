import json

import pytest

from app.core.exceptions import ResourceUnavailable
from app.engines.resistance.drug_sensitivity import resolve
from app.engines.resistance.population_model import integrate_populations
from app.engines.resistance.therapy_rotation import compare
from app.schemas.clone import Clone
from app.schemas.evidence import Evidence
from app.schemas.simulation import Parameter, Phase, Scenario
from evaluation.evaluate_clones import assignment_accuracy, run
from test_clones import profile_request


def test_assignment_permutation():
    assert assignment_accuracy(["a", "a", "b"], ["x", "x", "y"]) == 1
    assert assignment_accuracy(["a", "a", "b", "b"], ["x"] * 4) == .5


def test_manifest_truth_is_separate(tmp_path):
    request = profile_request()
    (tmp_path / "request.json").write_text(json.dumps(request))
    truth = {f"synthetic-{i}": "high" if i < 20 else "low" for i in range(32)}
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"cases": [{"request": "request.json", "truth": truth}]}))
    result = run(manifest, 42)
    assert result["mean_adjusted_rand_index"] == 1
    assert result["mean_matched_assignment_accuracy"] == 1


def test_citations_do_not_determine_rates():
    with pytest.raises(ResourceUnavailable):
        resolve(Evidence(status="unavailable", citations=[]), "synthetic", "agent")


def population_scenario():
    return Scenario(
        clones=[Clone(clone_id="a", parent_id=None, role="ambiguous",
                      fraction=1, mutation_indices=[], confidence=None)],
        schedules={"a": [Phase(agent="synthetic", days=2)],
                   "b": [Phase(agent="synthetic", days=1),
                         Phase(agent="synthetic", days=1)]},
        parameters=[Parameter(clone_id="a", agent="synthetic",
                              rate_per_day=.1, provenance="simulated")],
    )


def test_population_primitive_and_compare():
    import numpy as np

    scenario = population_scenario()
    days, rows = integrate_populations(scenario, "a")
    np.testing.assert_allclose(rows[:, 0], np.exp(.1 * days))
    assert compare(scenario).trajectories["a"][-1].fractions == {"a": 1}


def test_missing_phase_rate():
    scenario = population_scenario()
    scenario.parameters.clear()
    with pytest.raises(ValueError):
        integrate_populations(scenario, "a")


def test_compare_rejects_unequal_horizons():
    scenario = population_scenario()
    scenario.schedules["b"] = [Phase(agent="synthetic", days=3)]
    with pytest.raises(ValueError):
        compare(scenario)
