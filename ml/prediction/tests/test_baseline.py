import json
from dataclasses import replace

import numpy as np
import pytest
from sklearn.metrics import average_precision_score, roc_auc_score

from contracts.python.validate import validate_contract
from ml.pathways.references import DATA as ANNOTATIONS
from ml.prediction.baseline import bootstrap, export, features, resamples, train
from ml.prediction.dataset import DATA, HASHES, Patient, assign, load, verify

P = Patient("P1", "S1", "1", "Basal", frozenset(["A", "B"]))


def test_repeat_samples_are_one_patient():
    later = replace(P, sample="S2")
    assert assign([later, P])["train"] == [P]
    assert assign([P, later]) == assign([later, P])


@pytest.mark.parametrize(
    "other",
    [
        replace(P, cohort="4"),
        replace(P, subtype="LumA"),
        replace(P, subtype="NC"),
        replace(P, cohort=""),
    ],
)
def test_reject_conflicts_and_missing_labels(other):
    with pytest.raises(ValueError):
        assign([P, other])


def test_no_label_or_cohort_features():
    x = features(
        [P, replace(P, subtype="Her2", cohort="4"), replace(P, genes=frozenset())],
        ["A", "C"],
        {"set": ["A", "B", "X"]},
    )
    assert x.tolist() == [[1, 0, 2], [1, 0, 2], [0, 0, 0]]


def test_corruption():
    with pytest.raises(ValueError, match="checksum"):
        verify("data_mutations.txt", b"unexpected")


def test_no_single_class_training():
    with pytest.raises(ValueError):
        train(np.ones((2, 2)), np.zeros(2))


def test_paired_bootstrap_handles_ties():
    y = np.array([0, 1, 1, 1, 0, 0, 0])
    scores = np.array([0.9, 0.9, 0.4, 0.1, 0.1, 0.2, 0.3])
    indices = resamples(y)[:20]
    assert np.array_equal(indices, resamples(y)[:20])
    result = bootstrap(y, scores, indices)
    for i, draw in enumerate(indices):
        assert y[draw].sum() == 3
        assert result["auroc"][i] == pytest.approx(roc_auc_score(y[draw], scores[draw]))
        assert result["averagePrecision"][i] == pytest.approx(
            average_precision_score(y[draw], scores[draw])
        )


def test_contract():
    payload = export("example", "ten", 0.2, 0.1)
    assert payload["predictedClass"] == "Basal"
    assert not validate_contract("PredictionResult", json.loads(json.dumps(payload)))


@pytest.mark.skipif(
    not all((DATA / f).exists() for f in HASHES)
    or not (ANNOTATIONS / "manifest.json").exists(),
    reason="download METABRIC and Reactome first",
)
def test_real_cohort():
    groups, genes, sets, info = load()
    rows = [p for part in groups.values() for p in part]
    assert len(rows) == len({p.patient for p in rows})
    assert len(rows) + sum(info["excluded"].values()) == info["samples"]
    assert len(genes) == 168 and len(sets) == 4
    assert all(p.genes <= set(genes) for p in rows)
    assert all(
        {p.subtype == "Basal" for p in part} == {False, True}
        for part in groups.values()
    )
    assert {p.cohort for p in groups["test"]} == {"4"}
    assert {p.cohort for p in groups["validation"]} == {"5"}
