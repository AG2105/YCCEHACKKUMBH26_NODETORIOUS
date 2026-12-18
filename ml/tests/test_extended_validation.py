from pathlib import Path

import numpy as np
import pytest
from app.engines.signatures.indel import CHANNELS, channel, decompose
from evaluation.outcomes import forecast


@pytest.mark.parametrize("seq,ref,alt,expected", [
    ("ACCCCCCC", "AC", "A", "1:Del:C:5"),
    ("GAAT", "G", "GA", "1:Ins:T:2"),
    ("GACACT", "GAC", "G", "2:Del:R:1"),
    ("GACAT", "GAC", "G", "2:Del:M:1"),
    ("GTT", "G", "GAC", "2:Ins:R:0"),
    ("GACGTATACGTA", "GACGTAT", "G", "5:Del:M:5"),
])
def test_channels(seq, ref, alt, expected):
    assert len(set(CHANNELS)) == 83
    assert channel(seq, 0, ref, alt) == expected


def test_indel_errors():
    with pytest.raises(ValueError, match="mismatch"):
        channel("AC", 0, "AG", "A")
    with pytest.raises(ValueError, match="Complex"):
        channel("AC", 0, "AC", "T")
    with pytest.raises(ValueError, match="Unverified"):
        decompose({}, b"invalid")


def test_held_out_volume():
    for recent in (False, True):
        for target in (1, 10000):
            assert forecast(np.array([0, 2, 4, 6]), np.array([5, 10, 20, target]), recent) == pytest.approx(40)


@pytest.mark.skipif(not (Path(__file__).parents[1]/"tmp/id.txt").exists(), reason="Requires ID matrix")
def test_real_id_reference():
    raw = (Path(__file__).parents[1]/"tmp/id.txt").read_bytes()
    vector = np.loadtxt(raw.splitlines()[1:], usecols=1)
    counts = dict(zip(CHANNELS, np.rint(vector*100000).astype(int).tolist(), strict=True))
    result = decompose(counts, raw)
    assert result["reconstructionCosine"] > .999
    assert result["attributedCounts"]["ID1"] > 99000
    with pytest.raises(ValueError):
        decompose({"unknown": 1}, raw)
    with pytest.raises(ValueError, match="requested assembly"):
        decompose(counts, raw, build="GRCh38", bootstrap=True)
    fitted = decompose(counts, raw, bootstrap=True)
    uncertainty = fitted.pop("exposureUncertainty")
    assert fitted == result
    assert uncertainty == decompose(counts, raw, bootstrap=True)["exposureUncertainty"]
    assert set(uncertainty["signatures"]) == set(result["attributedCounts"])
    assert uncertainty["signatures"]["ID1"]["stability"] == 1
