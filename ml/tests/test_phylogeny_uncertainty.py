import numpy as np
import pytest
from app.engines.clonal.phylogeny import annotate, enumerate_forests
from app.services.clonal_analysis import infer, phylogeny
from app.services.contract_validation import validate
from app.services.joint_clonality import report
from evaluation.phylogeny_validation import TRUTHS, recovery, synthetic_request
from test_clones import profile_request


@pytest.mark.parametrize("truth", TRUTHS)
def test_noiseless_topology_recovery_and_exclusive_population(truth):
    parents, prevalences = TRUTHS[truth]
    request, memberships = synthetic_request(prevalences, 10_000, None)
    result = report(request)["result"]
    validate("ClonalResult", result)
    assert recovery(result, memberships, parents) == (True, True, True)
    diagnostics = result["phylogenyDiagnostics"]
    assert len(diagnostics["prevalences"]) == 9
    assert not diagnostics["enumerationTruncated"]
    assert diagnostics["topologySupport"][0]["conditionalSupport"] == 1
    for clone in result["clones"]:
        label = memberships.index(set(clone["mutationIds"]))
        exclusive = prevalences[label][0] - sum(
            row[0]
            for parent, row in zip(parents, prevalences, strict=True)
            if parent == label
        )
        assert clone["exclusivePopulationFraction"] == pytest.approx(
            exclusive, abs=0.003
        )


@pytest.mark.parametrize(
    ("points", "parents", "rejection"),
    [
        ([[0.5], [0.6]], [None, 0], "parentPrevalenceEdges"),
        ([[0.8], [0.5], [0.4]], [None, 0, 0], "childSumsOrExclusiveFractions"),
        ([[0.7, 0.4], [0.4, 0.7]], [None, None], "rootMass"),
        ([[0.8, 0.4], [0.4, 0.8]], [None, 0], "parentPrevalenceEdges"),
    ],
)
def test_impossible_prevalences(points, parents, rejection):
    result, truncated, rejected = enumerate_forests(
        points, points, fixed_parents=parents
    )
    assert result == [] and not truncated
    assert rejected[rejection] > 0


def test_overlapping_draws_recover_candidate_excluded_at_point_estimate():
    clones = [
        {
            "cloneId": "a",
            "cellularPrevalence": 0.64,
            "exclusivePopulationFraction": None,
            "parentCloneId": None,
            "classification": "UNRESOLVED",
        },
        {
            "cloneId": "b",
            "cellularPrevalence": 0.39,
            "exclusivePopulationFraction": None,
            "parentCloneId": None,
            "classification": "UNRESOLVED",
        },
    ]
    # At the means only a -> b fits. Root siblings fit two whole-sample draws.
    draws = np.array([[[0.58, 0.60, 0.67, 0.71]], [[0.39, 0.39, 0.39, 0.39]]])
    kwargs = {"sample_ids": ["one"], "draws": draws, "method": "single-sample-jeffreys"}
    result = {
        "clones": clones,
        "alternativeTrees": [],
        "warnings": [],
        "assumptions": [],
    }
    output = annotate(result, **kwargs)
    assert output == annotate(result, **kwargs)
    assert output["alternativeTrees"][0]["edges"] == []
    assert [
        row["conditionalSupport"]
        for row in output["phylogenyDiagnostics"]["topologySupport"]
    ] == [0.5, 1]
    assert [
        row["pointFeasible"]
        for row in output["phylogenyDiagnostics"]["topologySupport"]
    ] == [False, True]
    assert all(
        clone["parentCloneId"] is None and clone["exclusivePopulationFraction"] is None
        for clone in output["clones"]
    )
    limited = annotate(result, **kwargs, maximum=1)
    assert limited["phylogenyDiagnostics"]["enumerationTruncated"]
    assert limited["clones"] == clones


def test_search_budget_is_explicit_even_before_first_feasible_candidate():
    points = [[0.7], [0.5]]
    trees, truncated, rejected = enumerate_forests(points, points, search_limit=1)
    assert trees == [] and truncated and rejected["rootMass"] == 1


def test_legacy_single_sample_without_counts_keeps_point_tree_and_null_support():
    request = profile_request()
    baseline = infer(request)
    assert "phylogenyDiagnostics" not in baseline
    refined = phylogeny(dict(request, clonalResult=baseline))
    validate("ClonalResult", refined)
    diagnostic = refined["phylogenyDiagnostics"]
    assert [c["cloneId"] for c in baseline["clones"]] == [
        c["cloneId"] for c in refined["clones"]
    ]
    assert diagnostic["drawCount"] == 0
    assert len(refined["alternativeTrees"]) == 1
    assert diagnostic["topologySupport"][0]["conditionalSupport"] is None
    assert all(row["interval"] is None for row in diagnostic["prevalences"])


def test_single_sample_read_counts_support_tree_without_changing_cluster_ids():
    request = profile_request()
    for mutation in request["profile"]["mutations"]:
        mutation["totalReadDepth"] = 10_000
        mutation["alternateReadCount"] = round(mutation["vaf"] * 10_000)
        mutation["vaf"] = mutation["alternateReadCount"] / 10_000
    initial = infer(request)
    result = phylogeny(dict(request, clonalResult=initial))
    validate("ClonalResult", result)
    diagnostics = result["phylogenyDiagnostics"]
    assert diagnostics["drawCount"] == 128
    assert diagnostics["topologySupport"][0]["conditionalSupport"] == 1
    assert all(row["interval"] is not None for row in diagnostics["prevalences"])


def test_point_and_segment_copy_number_conflict_is_rejected():
    request = profile_request()
    request["profile"]["mutations"][0]["totalCopyNumber"] = 3
    with pytest.raises(ValueError, match="copy numbers conflict"):
        infer(request)
