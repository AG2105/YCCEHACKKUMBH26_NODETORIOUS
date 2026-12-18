import numpy as np
import pytest

from evaluation.metrics import binary_auroc, exposure_cosine
from training.prepare_dataset import split_groups


def test_group_isolation():
    groups = np.repeat(["a", "b", "c", "d", "e"], 2)
    train, test = split_groups(groups.tolist())
    assert set(groups[train]).isdisjoint(groups[test])
    assert np.array_equal(test, split_groups(groups.tolist())[1])


def test_metrics():
    x = np.array([0, 1])
    assert exposure_cosine(x, x[::-1]) == 0
    assert binary_auroc(x, x) == 1
    with pytest.raises(ValueError):
        exposure_cosine(x, np.zeros(2))
