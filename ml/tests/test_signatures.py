import numpy as np
import pytest

from ml.signatures.benchmark import benchmark
from ml.signatures.cosmic_loader import location
from ml.signatures.decomposition import fit
from ml.signatures.sbs96 import LABELS


@pytest.mark.skipif(not location("GRCh38").exists(), reason="Requires verified COSMIC matrix")
def test_withheld_recovery():
    baseline = benchmark(731)
    candidate = benchmark(731, select=True)
    assert len(candidate["samples"]) == 180
    for a, b in zip(baseline["samples"], candidate["samples"], strict=True):
        assert a["observed"] == b["observed"] and a["true"] == b["true"]
    assert candidate["summary"]["mean"] > baseline["summary"]["mean"]


def test_forward_boundaries():
    counts = dict.fromkeys(LABELS, 0)
    reference = ["SBS1", "SBS2"], np.eye(96, 2), {}
    assert fit(counts, reference, select=True)["reconstruction"]["cosineSimilarity"] is None
    counts[LABELS[0]], counts[LABELS[1]] = 300, 700
    output = fit(counts, reference, select=True)
    assert [x["exposure"] for x in output["signatures"]] == pytest.approx([.3, .7])
    assert output["reconstruction"]["error"] < 1e-8
    with pytest.raises(ValueError):
        fit(counts, reference, select=True, sparse=True)
    for invalid in [-1, .1, np.nan, np.inf]:
        counts[LABELS[0]] = invalid
        with pytest.raises(ValueError):
            fit(counts, reference, select=True)
