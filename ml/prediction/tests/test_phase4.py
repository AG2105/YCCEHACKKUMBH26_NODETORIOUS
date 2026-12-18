import json
from itertools import combinations, product
from math import fsum

import pytest
from scipy.special import expit

from contracts.python.validate import validate_contract
from ml.pathways.references import DATA
from ml.prediction import annotations
from ml.prediction.counterfactual import _search, counterfactual
from ml.prediction.explanation_contract import explain_with_contract
from ml.prediction.inference import (
    DOMAIN,
    IncompleteRecord,
    explain,
    load_model,
    predict,
    template,
)


def record(*active):
    r = template()
    r.update(DOMAIN, analysisId="arithmetic")
    r["features"] = {g: int(g in active) for g in r["features"]}
    return r


def test_decomposition(monkeypatch, tmp_path):
    monkeypatch.setattr(annotations, "DATA", tmp_path)
    r = record("TP53", "PIK3CA", "BRCA1", "AKT1")
    result, contract = explain_with_contract(r)
    assert result["annotations"] is None
    assert any(w["code"] == "ANNOTATIONS_UNAVAILABLE" for w in result["warnings"])
    assert not validate_contract("ModuleResult", contract)
    assert len(result["genes"]) == 168
    for row in result["genes"]:
        assert (
            row["contribution"] == row["coefficient"] * r["features"][row["featureId"]]
        )
    assert result["positive"] == ["TP53", "BRCA1"]
    assert result["negative"] == ["PIK3CA", "AKT1"]
    z = fsum([result["intercept"], *(row["contribution"] for row in result["genes"])])
    assert z == result["basalLogOdds"] == result["reconstructedLogOdds"]
    assert (
        expit(z)
        == result["basalProbability"]
        == predict(r)["classProbabilities"][0]["probability"]
    )
    r["features"] = dict(reversed(list(r["features"].items())))
    assert explain(r) == result


@pytest.mark.skipif(
    not (DATA / "manifest.json").exists(), reason="requires pinned resources"
)
def test_reactome():
    result, contract = explain_with_contract(record("BRCA1", "BRCA2", "TP53"))
    assert not validate_contract("ModuleResult", contract)
    rows = result["annotations"]["pathways"]
    repair = next(p for p in rows if p["pathwayId"] == "R-HSA-73894")
    assert {"BRCA1", "BRCA2"} <= set(repair["genes"])
    assert sum("BRCA1" in p["genes"] for p in rows) > 1
    values = {t["featureId"]: t["value"] for t in result["terms"]}
    for row in rows:
        assert row["overlap"] == len(set(row["genes"]))
        assert row["logOddsSum"] == fsum(values[g] for g in set(row["genes"]))
        assert "pValue" not in row


def test_search_and_invariance():
    r = record("TP53", "PIK3CA")
    before = json.dumps(r)
    a = counterfactual(r, max_edits=1, candidates=["PIK3CA", "TP53"])
    assert json.dumps(r) == before
    assert a == counterfactual(r, max_edits=1, candidates=["TP53", "PIK3CA"])
    assert a["changedGenes"] == ["TP53"]
    assert a["status"] == "crossed" and a["thresholdCrossed"]
    assert (
        a["original"]["basalProbability"]
        >= a["threshold"]
        > a["hypothetical"]["basalProbability"]
    )
    assert a["editCount"] == len(a["edits"]) == 1
    assert not validate_contract("CounterfactualResult", a["contract"])
    assert (
        a["hypothetical"]["basalProbability"]
        == predict(record("PIK3CA"))["classProbabilities"][0]["probability"]
    )
    assert a["logOddsChange"] == pytest.approx(
        -predict(record("TP53"))["featureContributions"][0]["value"]
    )


def test_two_edit_minimum_and_restrictions():
    r = record()
    options = ["BRCA1", "BRCA2"]
    success = counterfactual(r, candidates=options, max_edits=2)
    assert success["status"] == "crossed" and success["editCount"] == 2
    for kwargs in [
        {"max_edits": 0},
        {"candidates": []},
        {"max_edits": 1, "candidates": options},
        {"immutable": ["BRCA2"], "candidates": options},
    ]:
        report = counterfactual(r, **kwargs)
        assert report["status"] == "no_solution"
        assert report["hypothetical"] is report["logOddsChange"] is None
        assert report["editCount"] == 0 and not report["thresholdCrossed"]
        assert not validate_contract("CounterfactualResult", report["contract"])


@pytest.mark.parametrize(
    "kwargs",
    [
        {"max_edits": -1},
        {"max_edits": 169},
        {"max_edits": True},
        {"candidates": ["tp53"]},
        {"immutable": ["bad"]},
    ],
)
def test_reject_bad_config(kwargs):
    with pytest.raises(ValueError):
        counterfactual(record(), **kwargs)


@pytest.mark.parametrize(
    "change",
    [
        {"tissue": "other"},
        {"assembly": None},
        {"panel": "exome"},
        {"sampleType": "Metastasis"},
    ],
)
def test_unsupported(change):
    result = counterfactual({**record("TP53"), **change})
    assert result["status"] == "unsupported" and not result["edits"]


def test_unknown_features_and_ood():
    r = record("TP53")
    r["features"].pop("BRCA1")
    for func in [explain, counterfactual]:
        with pytest.raises(IncompleteRecord):
            func(r)
    assert counterfactual(record("HRAS"))["status"] == "unsupported"
    assert counterfactual(record(*load_model()["features"]))["status"] == "unsupported"


def test_exact_threshold_and_capacity():
    model = {
        "features": ["A", "B", "C"],
        "coefficients": [1.0, 1.0, 0.0],
        "intercept": -1.0,
        "maxBurden": 1,
        "threshold": 0.5,
    }
    calls = {"A": 0, "B": 0, "C": 1}
    assert not _search(model, calls, set(calls), 1, False)
    assert _search(model, calls, set(calls), 2, False) == ["A", "C"]
    assert _search(model, {"A": 1, "B": 0, "C": 0}, {"A"}, 1, True) == ["A"]


def test_exhaustive_frozen_subspace():
    model = load_model()
    genes = ["BRCA1", "BRCA2", "TP53", "PIK3CA", "AKT1", "EGFR"]
    beta = dict(zip(model["features"], model["coefficients"], strict=True))

    def basal(active):
        return (
            expit(fsum([model["intercept"], *(beta[g] for g in active)]))
            >= model["threshold"]
        )

    for bits in product((0, 1), repeat=len(genes)):
        active = {g for g, x in zip(genes, bits, strict=True) if x}
        calls = record(*active)["features"]
        for budget in range(4):
            expected = next(
                (
                    k
                    for k in range(1, budget + 1)
                    if any(
                        basal(active.symmetric_difference(changes)) != basal(active)
                        for changes in combinations(genes, k)
                    )
                ),
                0,
            )
            changed = _search(model, calls, set(genes), budget, basal(active))
            assert len(changed) == expected and set(changed) <= set(genes)
            if changed:
                assert basal(active.symmetric_difference(changed)) != basal(active)
