from copy import deepcopy

import numpy as np
import pytest
from app.services.clonal_analysis import infer, phylogeny
from app.services.contract_validation import validate
from app.services.joint_clonality import forests, observation, report
from test_clones import profile_request


def joint():
    req = profile_request()
    p = req["profile"]
    p["copyNumberSegments"] = []
    first = p["sampleMetadata"][0]
    first["sampleId"] = "a"
    first["metadata"]["clonality"].update(advanced=True, focusSampleId="a")
    second = deepcopy(first)
    second["sampleId"] = "b"
    p["sampleMetadata"].append(second)
    prototype = deepcopy(p["mutations"][0])
    p["mutations"] = []
    for i in range(24):
        for sample in (first, second):
            sid = sample["sampleId"]
            prevalence = ([.7, .2] if sid == "a" else [.2, .7])[i//12]
            item = deepcopy(prototype)
            item.update(sampleId=sid, mutationId=f"{sid}-{i}", position=100+i,
                        endPosition=100+i, vaf=prevalence*.4, totalCopyNumber=2,
                        totalReadDepth=1000, alternateReadCount=round(prevalence*400))
            sample["metadata"]["clonality"]["mutationMultiplicities"][item["mutationId"]] = 1
            p["mutations"].append(item)
    return req


def test_joint_crossing_and_api(clonal_client):
    req = joint()
    validate("ProfileAnalysisRequest", req)
    r = report(req)
    validate("ClonalResult", r["result"])
    assert r == report(req)
    assert len(r["result"]["clones"]) == 2
    assert len(r["result"]["alternativeTrees"]) == 1
    assert r["result"]["alternativeTrees"][0]["edges"] == []
    assert infer(req) == r["result"]
    assert phylogeny(dict(req, clonalResult=r["result"])) == r["result"]
    mismatched = deepcopy(r["result"])
    mismatched["alternativeTrees"].clear()
    with pytest.raises(ValueError, match="reproducible clustering"):
        phylogeny(dict(req, clonalResult=mismatched))
    from test_clonal_api import post
    status, body, _ = post(clonal_client, "/clonality/joint-report", req)
    assert status == 200, body
    assert np.all(np.array(r["prevalences"]) <= 1)
    assert sum(c["exclusivePopulationFraction"] for c in r["result"]["clones"]) <= 1


def test_missing_calls_are_not_absence():
    req = joint()
    req["profile"]["mutations"].pop()
    output = report(req)
    result = output["result"]
    validate("ClonalResult", result)
    diag = result["phylogenyDiagnostics"]
    assert sum(row["missingMutations"] for row in diag["prevalences"]) == 1
    assert any(obs.get("missingReason") == "LOCUS_UNOBSERVED" and obs["mutationId"] is None
               for locus in output["observations"] for obs in locus)
    assert diag["topologySupport"] and all(row["conditionalSupport"] is None for row in diag["topologySupport"])
    assert all(clone["exclusivePopulationFraction"] is None for clone in result["clones"])


def test_no_complete_sample_is_unavailable_over_api(clonal_client):
    from test_clonal_api import post

    req = joint()
    req["profile"]["mutations"].pop()
    req["profile"]["mutations"].pop(0)
    status, body, _ = post(clonal_client, "/clonality/joint-report", req)
    assert status == 503
    assert "at least one sample" in body["error"]["message"]


def test_missing_whole_clone_sample_prevalence_is_null():
    req = joint()
    req["profile"]["mutations"] = [
        item for item in req["profile"]["mutations"]
        if not (item["sampleId"] == "b" and item["position"] >= 112)
    ]
    # Keep exact cluster CCFs and still report the absent sample prevalence.
    result = report(req)["result"]
    validate("ClonalResult", result)
    rows = result["phylogenyDiagnostics"]["prevalences"]
    missing = next(row for row in rows if row["observedMutations"] == 0)
    assert missing["cellularPrevalence"] is None and missing["interval"] is None
    support = result["phylogenyDiagnostics"]["topologySupport"]
    assert support and all(row["pointFeasible"] is None and row["conditionalSupport"] is None for row in support)


def test_genotype_and_sex_cn():
    req = joint()
    p = req["profile"]
    item, sample = deepcopy(p["mutations"][0]), p["sampleMetadata"][0]
    config = sample["metadata"]["clonality"]
    config["mutationMultiplicities"] = {}
    config["inferMultiplicity"] = True
    item["totalCopyNumber"] = 4
    r = observation(item, sample, [])
    assert len(r["multiplicitySupport"]) == 4
    assert sum(m["weight"] for m in r["multiplicitySupport"]) == pytest.approx(1)
    item["chromosome"] = "X"
    with pytest.raises(Exception, match="normal X"):
        observation(item, sample, [])
    config["normalCopyNumbers"] = {"X": 1}
    with_normal_cn = observation(item, sample, [])["mean"]
    config["normalCopyNumbersByMutation"] = {item["mutationId"]: 0}
    assert observation(item, sample, [])["mean"] != with_normal_cn
    config["copyNumberStates"] = {item["mutationId"]: [
        {"fraction": .5, "totalCopyNumber": 2, "mutationMultiplicity": 1},
        {"fraction": .5, "totalCopyNumber": 4, "mutationMultiplicity": 2}]}
    assert observation(item, sample, [])["multiplicitySupport"][0]["multiplicity"] == 1.5
    config["copyNumberStates"][item["mutationId"]][0]["fraction"] = .9
    with pytest.raises(ValueError, match="sum"):
        observation(item, sample, [])
    config["copyNumberStates"][item["mutationId"]] = [
        {"fraction": .5, "totalCopyNumber": 2},
        {"fraction": .5, "totalCopyNumber": 4},
    ]
    with pytest.raises(Exception, match="state-specific"):
        observation(item, sample, [])


def test_advanced_single_sample_needs_no_focus_selector():
    req = joint()
    req["profile"]["sampleMetadata"] = req["profile"]["sampleMetadata"][:1]
    req["profile"]["mutations"] = [m for m in req["profile"]["mutations"] if m["sampleId"] == "a"]
    req["profile"]["sampleMetadata"][0]["metadata"]["clonality"].pop("focusSampleId")
    req["profile"]["sampleMetadata"][0]["metadata"]["clonality"]["inferMultiplicity"] = True
    req["profile"]["sampleMetadata"][0]["metadata"]["clonality"]["mutationMultiplicities"] = {}
    result = report(req)
    assert result["focusSampleId"] == "a"


def test_infeasible_joint_prevalences_do_not_create_a_candidate_tree():
    req = joint()
    for item in req["profile"]["mutations"]:
        sample_id = item["sampleId"]
        cluster_index = int(item["mutationId"].rsplit("-", 1)[1]) // 12
        prevalence = (
            [.8, .4][cluster_index] if sample_id == "a"
            else [.4, .8][cluster_index]
        )
        item["vaf"] = prevalence * .4
        item["alternateReadCount"] = round(prevalence * 400)
    result = report(req)
    assert result["result"]["alternativeTrees"] == []
    assert all(clone["exclusivePopulationFraction"] is None
               for clone in result["result"]["clones"])
    assert result["result"]["warnings"][-1]["code"] == "NO_FEASIBLE_TOPOLOGY"


def test_tree_equal_and_multiple():
    trees, truncated = forests(np.array([[.4,.4],[.4,.4]]))
    assert len(trees) == 3 and not truncated
    trees, truncated = forests(np.array([[.6,.6],[.2,.2]]), maximum=1)
    assert len(trees) == 1 and truncated
    trees, truncated = forests(np.array([[.8,.4],[.4,.8]]))
    assert not trees and not truncated


def test_identity_conflicts():
    req = joint()
    req["profile"]["mutations"][0]["vaf"] = .01
    with pytest.raises(ValueError, match="VAF"):
        report(req)


def test_multiplicity_exceeding_copy_number_rejected():
    req = joint()
    sample = req["profile"]["sampleMetadata"][0]
    item = req["profile"]["mutations"][0]
    sample["metadata"]["clonality"]["mutationMultiplicities"][item["mutationId"]] = 3
    with pytest.raises(ValueError, match="Invalid biological parameter"):
        report(req)


def test_invalid_clonality_metadata_is_a_validation_error():
    req = joint()
    req["profile"]["sampleMetadata"][0]["metadata"]["clonality"] = []
    with pytest.raises(ValueError, match="configuration must be an object"):
        infer(req)
