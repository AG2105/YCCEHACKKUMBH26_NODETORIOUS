import hashlib
import json
from math import comb, log10

import numpy as np
import pytest
from scipy.special import expit
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from ml.pathways.network import MutationEvidence, NetworkRequest, analyze
from ml.pathways.references import Reference
from ml.pathways.string_graph import graph_from_edges
from ml.prediction.competition_evaluation import calibrate, projection, serialize
from ml.prediction.competition_evaluation import test_metrics as measure_test_metrics
from ml.prediction.competition_model import (
    ASSAY,
    VERSION,
    features,
    load,
    predict,
    raw_scores,
)


def test_binary_ora_and_network_projection():
    spec = {
        "genes": ["A", "B", "C", "D"],
        "pathways": {"x": ["A", "B"]},
        "networks": {"network": {"x": [0.1, 0.2, 0.3, -0.2]}},
    }
    columns = ["gene:A", "direct:x", "ora:x", "network:x"]
    result = features([{"A", "C"}, set(), {"A", "B"}], spec, columns)
    tail_one = (comb(2, 1) * comb(2, 1) + comb(2, 2) * comb(2, 0)) / comb(4, 2)
    np.testing.assert_allclose(
        result, [[1, 1, -log10(tail_one), 0.2], [0, 0, 0, 0], [1, 2, log10(6), 0.15]]
    )
    with pytest.raises(ValueError, match="assay footprint"):
        features([{"unassayed"}], spec, columns)


def test_projected_network_features_match_actual_multi_gene_walk():
    graph = graph_from_edges(
        ("A", "B", "C"),
        np.array([0, 1]),
        np.array([1, 2]),
        np.array([800, 900]),
        700,
        True,
    )
    genes = ["A", "B", "C", "D"]
    ref = Reference(set(genes), {"target": ("Target", {"C", "D"})}, [], [])
    values = projection(genes, ref, graph)
    spec = {"genes": genes, "networks": {"network": values}}
    predicted = features([{"A", "D"}], spec, ["network:target"])[0, 0]
    actual = analyze(
        NetworkRequest((MutationEvidence("1", "A"), MutationEvidence("2", "D"))),
        ref,
        graph,
    )
    assert predicted == pytest.approx(
        actual["pathways"][0]["network"]["excessMean"], abs=1e-9
    )


@pytest.mark.parametrize(
    "classifier",
    [LogisticRegression(), GradientBoostingClassifier(max_depth=2, random_state=42)],
)
def test_saved_model_matches_independent_sklearn_inference(classifier):
    rng = np.random.default_rng(605)
    x = rng.normal(size=(45, 4))
    y = x[:, 0] + 0.4 * x[:, 1] > 0
    fit = make_pipeline(StandardScaler(), classifier).fit(x[:32], y[:32])
    reconstructed = raw_scores(x[32:], serialize(fit))
    np.testing.assert_allclose(reconstructed, fit.decision_function(x[32:]), atol=1e-12)


def test_calibration_and_artifact_checksum(tmp_path):
    y = np.array([0, 1, 0, 1, 1, 0])
    scores = np.array([-2.0, 0.7, -0.4, 1.4, 0.3, -0.5])
    offset, threshold = calibrate(scores, y)
    p = expit(scores + offset)
    assert p.mean() == pytest.approx(y.mean())
    assert ((p >= threshold) == y).all()
    artifact = {
        "modelVersion": VERSION,
        "assay": ASSAY,
        "featureSpec": {"genes": ["A"]},
        "featureOrder": ["gene:A"],
        "model": {
            "kind": "linear",
            "mean": [0.0],
            "scale": [1.0],
            "coefficients": [2.0],
            "intercept": -1.0,
        },
        "calibrationOffset": 0.0,
        "threshold": 0.5,
    }
    path = tmp_path / "model.json"
    path.write_text(json.dumps(artifact), encoding="utf8")
    pin = hashlib.sha256(path.read_bytes()).hexdigest()
    read = load(path, expected_sha256=pin)
    assert predict(["A", "A"], assay=ASSAY, artifact=read)[
        "basalProbability"
    ] == pytest.approx(expit(1))
    assert predict([], assay=ASSAY, artifact=read)["basalProbability"] == pytest.approx(
        expit(-1)
    )
    with pytest.raises(ValueError, match="assay"):
        predict(["A"], assay="WGS", artifact=read)
    read["model"]["intercept"] = 3
    assert load(path, expected_sha256=pin)["model"]["intercept"] == -1
    path.write_text("{}", encoding="utf8")
    with pytest.raises(ValueError, match="checksum"):
        load(path, expected_sha256=pin)


def test_bootstrap_identity_includes_all_requested_metrics():
    y = np.array([0, 0, 1, 1])
    p = np.array([0.1, 0.2, 0.3, 0.9])
    score, boot = measure_test_metrics(y, p, 0.5, np.array([[0, 1, 2, 3]]))
    assert set(boot) == {
        "auroc",
        "averagePrecision",
        "balancedAccuracy",
        "brier",
        "sensitivity",
        "specificity",
    }
    for name, vector in boot.items():
        assert vector[0] == pytest.approx(score[name])
