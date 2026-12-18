import json
import os
import sys
from math import log

import numpy as np
import pytest
from scipy.special import expit

from contracts.python.validate import validate_contract
from ml.pathways.references import DATA as REFERENCES
from ml.prediction import inference as api
from ml.prediction.cli import main
from ml.prediction.dataset import DATA, HASHES, load
from ml.prediction.freeze import build, calibration, serialize, verify_baseline


@pytest.fixture
def example():
    record = api.template()
    record.update(api.DOMAIN, analysisId="arithmetic-check")
    record["features"] = dict.fromkeys(record["features"], 0)
    record["features"]["TP53"] = 1
    return record


def test_explanation_and_contract(example):
    output = api.predict(example)
    assert not validate_contract("PredictionResult", output)
    explanation = api.explain(example)
    p = output["classProbabilities"][0]["probability"]
    assert log(p / (1 - p)) == pytest.approx(
        explanation["intercept"] + sum(t["value"] for t in explanation["terms"])
    )
    assert output["predictedClass"] == (
        "Basal" if p >= explanation["threshold"] else "Other"
    )
    assert output["featureContributions"] == explanation["terms"]
    assert len(api.inspect_coefficients()["coefficients"]) == 168
    example["features"] = dict(reversed(list(example["features"].items())))
    assert output == api.predict(example)


@pytest.mark.parametrize("bad", [True, 1.0, "1", -1, 2, [], float("nan")])
def test_bad_values(example, bad):
    example["features"]["TP53"] = bad
    with pytest.raises(ValueError):
        api.predict(example)


def test_missing_and_unknown(example):
    example["features"]["TP53"] = None
    del example["features"]["BRCA1"]
    with pytest.raises(api.IncompleteRecord) as exc:
        api.predict(example)
    assert exc.value.warnings[0]["message"] == "BRCA1, TP53"
    example["features"]["unknown"] = 1
    with pytest.raises(ValueError, match="exact"):
        api.predict(example)
    with pytest.raises(ValueError, match="Duplicate"):
        json.loads('{"TP53":0,"TP53":1}', object_pairs_hook=api.unique_keys)


def test_domain(example):
    example["features"]["TP53"] = 0
    assert "ALL_ZERO" in {w["code"] for w in api.predict(example)["warnings"]}
    example["tissue"] = "other"
    del example["assembly"]
    example["features"] = dict.fromkeys(example["features"], 1)
    warnings = api.predict(example)["warnings"]
    assert sum(w["code"] == "OUT_OF_DOMAIN" for w in warnings) == 2
    assert {"UNSEEN_MUTATION", "UNVERIFIED_CONTEXT"} <= {w["code"] for w in warnings}


def test_integrity(tmp_path, monkeypatch):
    model = api.load_model()
    model["intercept"] += 1
    path = tmp_path / "model.json"
    path.write_text(json.dumps(model))
    monkeypatch.setattr(api, "MODEL", path)
    with pytest.raises(ValueError, match="integrity"):
        api.load_model()


def test_cli(example, tmp_path, monkeypatch, capsys):
    path = tmp_path / "input.json"
    monkeypatch.setattr(sys, "argv", ["cli", "predict", "--input", str(path)])
    path.write_text(json.dumps(example))
    main()
    assert json.loads(capsys.readouterr().out) == api.predict(example)
    example["features"].pop("TP53")
    path.write_text(json.dumps(example))
    with pytest.raises(SystemExit) as err:
        main()
    assert err.value.code == 2
    assert (
        json.loads(capsys.readouterr().err)["warnings"][0]["code"] == "MISSING_FEATURES"
    )


@pytest.mark.skipif(
    not all((DATA / name).exists() for name in HASHES)
    or not (REFERENCES / "manifest.json").exists()
    or not (DATA / "final/split.json").exists(),
    reason="requires original study and split",
)
def test_frozen_replay():
    groups, genes, _, _ = load()
    if os.environ.get("MED03_NO_TRAIN") == "1":
        # Audit persisted inference without invoking the training entry point.
        rebuilt = api.load_model()
        assert genes == rebuilt["features"]
        validation = groups["validation"]
        logits = np.array(
            [
                rebuilt["intercept"]
                + np.dot([gene in p.genes for gene in genes], rebuilt["coefficients"])
                for p in validation
            ]
        )
        metrics = calibration(
            np.array([int(p.subtype == "Basal") for p in validation]), logits
        )
        expected_metrics = json.loads((DATA / "final/evaluation.json").read_text())[
            "models"
        ]["panel"]["validation"]
        assert metrics["raw"]["brier"] == pytest.approx(
            expected_metrics["brier"], abs=1e-14
        )
    else:
        rebuilt, metrics = build()
        assert serialize(rebuilt) == serialize(api.load_model())
    verify_baseline(rebuilt, DATA / "final")
    assert metrics["delta95"][0] < 0 < metrics["delta95"][1]
    saved = json.loads((DATA / "final/evaluation.json").read_text())["models"]["panel"]
    for part in groups.values():
        for patient in part:
            record = {
                "analysisId": "audit",
                "featureSchemaVersion": rebuilt["featureSchemaVersion"],
                "features": {g: int(g in patient.genes) for g in genes},
                **api.DOMAIN,
            }
            expected = expit(
                saved["intercept"]
                + np.dot(
                    [record["features"][g] for g in saved["features"]],
                    saved["coefficients"],
                )
            )
            _, _, logit, _ = api._score(record)
            assert expit(logit) == pytest.approx(expected, abs=1e-14)
