import json
from copy import deepcopy

import numpy as np
import pytest
from app.engines.clonal.phylogeny import annotate, candidates
from app.engines.clonal.uncertainty import ccf_interval
from app.engines.resistance.assays import forecast, summarize
from app.services.clonal_analysis import infer, phylogeny
from app.services.clonal_simulation import simulate
from app.services.contract_validation import validate
from scripts.compare_schedules import compare
from test_clones import FIXTURES, profile_request
from test_simulation import scenario


def test_uncertainty_shrinks_with_depth():
    low = ccf_interval(20, 100, 2)
    high = ccf_interval(200, 1000, 2)
    assert low[0] < .4 < low[1]
    assert high[1]-high[0] < low[1]-low[0]
    assert ccf_interval(100, 100, 2)[1] > 1  # no silent CCF clipping


def test_measured_membership_and_ccf_intervals():
    request = profile_request()
    for item in request["profile"]["mutations"]:
        item["totalReadDepth"] = 10000
        item["alternateReadCount"] = round(item["vaf"] * 10000)
        item["vaf"] = item["alternateReadCount"] / 10000
    result = infer(request)
    validate("ClonalResult", result)
    assert all(clone["confidence"] > .99 for clone in result["clones"])
    assert any(w["code"] == "CONDITIONAL_READ_COUNT_UNCERTAINTY" for w in result["warnings"])


def test_inconsistent_vaf_counts_rejected():
    request = profile_request()
    item = request["profile"]["mutations"][0]
    item["totalReadDepth"], item["alternateReadCount"] = 100, 1
    with pytest.raises(ValueError):
        infer(request)


def test_unique_tree_and_exclusive_fractions():
    request = json.loads((FIXTURES / "ClonalRequest.valid.json").read_text())
    for clone in request["clonalResult"]["clones"]:
        clone["parentCloneId"] = None
        clone["exclusivePopulationFraction"] = None
    result = phylogeny(request)
    validate("ClonalResult", result)
    assert result["clones"][1]["parentCloneId"] == result["clones"][0]["cloneId"]
    assert result["clones"][0]["exclusivePopulationFraction"] == pytest.approx(.6)
    assert result["clones"][1]["classification"] == "BRANCH"


def test_multiple_trees_remain_unselected():
    request = json.loads((FIXTURES / "ClonalResult.valid.json").read_text())
    request["clones"][0]["cellularPrevalence"] = .6
    request["clones"][1]["cellularPrevalence"] = .3
    for clone in request["clones"]:
        clone["parentCloneId"] = None
        clone["exclusivePopulationFraction"] = None
    result = annotate(request)
    assert len(result["alternativeTrees"]) == 2
    assert all(clone["parentCloneId"] is None for clone in result["clones"])
    assert all(clone["exclusivePopulationFraction"] is None for clone in result["clones"])


def test_known_infeasible_tree_not_invented():
    request = json.loads((FIXTURES / "ClonalResult.valid.json").read_text())
    request["clones"][1]["cellularPrevalence"] = 1
    trees, truncated = candidates(request["clones"])
    assert not trees and not truncated


def assay_request():
    request = json.loads((FIXTURES / "ResistanceRequest.valid.json").read_text())
    sample = request["profile"]["sampleMetadata"][0]
    sample["cancerType"] = "SYNTHETIC_DISEASE"
    request["drugIds"] = ["synthetic:drug1"]
    template = json.loads((FIXTURES / "ClinicalEvidence.valid.json").read_text())
    template.update(cancerType="SYNTHETIC_DISEASE", therapyIds=["synthetic:drug1"],
                    publicationIds=["synthetic:publication"], datasetVersion="synthetic-v1")
    request["clinicalEvidence"] = [template]
    sample["metadata"]["quantitativeResponseAssays"] = [{
        "cloneId": "synthetic-c1", "drugId": "synthetic:drug1", "durationDays": 2,
        "initialPopulation": 1,
        "controlPopulations": [2, 2.1, 1.9], "treatedPopulations": [1, 1.05, .95],
        "evidenceIds": [template["evidenceId"]],
    }]
    return request


def test_assay_ratio_and_context():
    request = assay_request()
    validate("ResistanceRequest", request)
    result = forecast(request)
    validate("ResistanceResult", result)
    first, second = result["relationships"]
    assert first["status"] == "SUPPORTED" and first["score"] == pytest.approx(.5)
    assert first["supportingEvidenceIds"] == ["synthetic-e1"]
    assert first["uncertainty"]["lower"] == pytest.approx(.5)
    assert second["status"] == "UNKNOWN" and second["score"] is None
    assert "not resistance probability" in first["metricDefinition"]


def test_disease_mismatch_is_unsupported():
    request = assay_request()
    request["clinicalEvidence"][0]["cancerType"] = "OTHER_SYNTHETIC_DISEASE"
    row = forecast(request)["relationships"][0]
    assert row["status"] == "UNSUPPORTED"
    assert row["score"] is None and not row["supportingEvidenceIds"]


@pytest.mark.parametrize("change", [
    {"controlPopulations": [0, 1, 1]}, {"treatedPopulations": [1]},
    {"durationDays": 0}, {"initialPopulation": "1"}, {"durationDays": True},
])
def test_assay_invalid_measurements(change):
    assay = assay_request()["profile"]["sampleMetadata"][0]["metadata"]["quantitativeResponseAssays"][0]
    with pytest.raises(ValueError):
        summarize(assay | change)


def test_transition_mass_conservation_and_zero_seeded_branch():
    request = scenario()
    config = request["scenarioConfiguration"]
    config.update(netGrowthRatesPerDay={"synthetic-c1": 0, "synthetic-c2": 0},
                  drugKillRatesPerDay={},
                  transitionRatesPerDay={"synthetic-c1": {"synthetic-c2": .1}})
    request["hypotheticalTherapySchedule"] = []
    request["clonalResult"]["clones"][1]["exclusivePopulationFraction"] = 0
    result = simulate(request)
    validate("SimulationResult", result)
    first, second = [np.array(row["values"]) for row in result["populationTrajectories"]]
    times = np.array(result["timePoints"])
    np.testing.assert_allclose(first, .6*np.exp(-.1*times), rtol=1e-7)
    np.testing.assert_allclose(first+second, .6, atol=1e-8)
    assert second[1] > 0


def test_logistic_matches_analytic():
    request = scenario()
    request["clonalResult"]["clones"] = [request["clonalResult"]["clones"][0]]
    request["hypotheticalTherapySchedule"] = []
    request["scenarioConfiguration"].update(
        netGrowthRatesPerDay={"synthetic-c1": .3}, drugKillRatesPerDay={},
        carryingCapacity=2,
    )
    result = simulate(request)
    times = np.array(result["timePoints"])
    expected = 2/(1+(2/.6-1)*np.exp(-.3*times))
    np.testing.assert_allclose(result["totalTumourBurden"], expected, rtol=1e-7)


def test_uncertainty_seeded_and_documented():
    request = scenario()
    request["scenarioConfiguration"]["uncertainty"] = {
        "draws": 8, "seed": 82,
        "ranges": [{"kind": "growth", "cloneId": "synthetic-c1", "lower": .05, "upper": .15}],
    }
    first, second = simulate(request), simulate(request)
    validate("SimulationResult", first)
    assert first["uncertainty"] == second["uncertainty"]
    assert first["simulatedControl"] == second["simulatedControl"]
    assert first["uncertainty"]["lower"] < first["uncertainty"]["upper"]
    assert first["uncertainty"]["confidenceLevel"] is None


def test_schedule_comparison_preserves_burden_and_fishplot():
    request = scenario()
    shifted = deepcopy(request["hypotheticalTherapySchedule"])
    shifted[0].update(startTime=0, endTime=2)
    output = compare(request, {"later": request["hypotheticalTherapySchedule"], "earlier": shifted})
    a, b = output["comparisons"].values()
    assert a["finalBurden"] == pytest.approx(b["finalBurden"])
    assert a["burdenAreaUnderCurve"] != b["burdenAreaUnderCurve"]
    np.testing.assert_allclose(np.sum(list(a["fishplotFractions"].values()), axis=0), 1)


def test_assay_derived_rates_match_observed_ratio():
    source = assay_request()
    source["clonalResult"]["clones"] = [source["clonalResult"]["clones"][0]]
    request = scenario()
    request["clonalResult"] = source["clonalResult"]
    request["resistanceResult"] = forecast(source)
    request["scenarioConfiguration"] = {
        "parameterProvenance": "assay-derived",
        "assayCalibration": {"resistanceRequest": source, "baselineDrugId": "synthetic:drug1"},
    }
    request["hypotheticalTherapySchedule"][0].update(startTime=0, endTime=2)
    request["timePoints"] = [0, 2]
    result = simulate(request)
    validate("SimulationResult", result)
    control = np.array([2, 2.1, 1.9])
    expected = .6*np.exp(np.log(control).mean())*.5
    assert result["totalTumourBurden"][-1] == pytest.approx(expected)
    assert result["simulatedControl"]["totalTumourBurden"][-1] == pytest.approx(expected / .5)
    assert result["warnings"][0]["code"] == "ASSAY_EXTRAPOLATION"


def test_cyclic_transitions_rejected():
    request = scenario()
    request["scenarioConfiguration"]["transitionRatesPerDay"] = {
        "synthetic-c1": {"synthetic-c2": .1},
        "synthetic-c2": {"synthetic-c1": .1},
    }
    with pytest.raises(ValueError):
        simulate(request)


def test_equal_prevalences_stay_ambiguous():
    request = json.loads((FIXTURES / "ClonalResult.valid.json").read_text())
    for clone in request["clones"]:
        clone["cellularPrevalence"] = .6
        clone["parentCloneId"] = None
        clone["exclusivePopulationFraction"] = None
    result = annotate(request)
    assert all(clone["parentCloneId"] is None for clone in result["clones"])
    assert result["warnings"][-1]["code"] == "EQUAL_PREVALENCE_AMBIGUITY"


def test_explicit_assay_resolver():
    from app.engines.resistance.drug_sensitivity import resolve
    from app.schemas.evidence import Citation, Evidence

    assay = assay_request()["profile"]["sampleMetadata"][0]["metadata"]["quantitativeResponseAssays"][0]
    evidence = Evidence(status="available", citations=[
        Citation(source="CIViC", source_id="synthetic-e1",
                 reference="synthetic:publication", level=None, disease="SYNTHETIC_DISEASE"),
    ])
    rate = resolve(evidence, "synthetic-c1", "synthetic:drug1", assay=assay)
    assert rate.provenance == "experimental"
    assert rate.rate_per_day == pytest.approx(np.log(.5)/2)


def test_supplied_exclusive_fractions_constrain_candidates():
    result = json.loads((FIXTURES / "ClonalResult.valid.json").read_text())
    result["clones"][0]["exclusivePopulationFraction"] = .5
    trees, truncated = candidates(result["clones"])
    assert trees == [] and not truncated
