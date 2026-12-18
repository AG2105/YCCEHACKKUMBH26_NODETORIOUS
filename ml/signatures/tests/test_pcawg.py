import json

import pytest

from ml.signatures import pcawg
from ml.signatures.pcawg_download import CACHE, SOURCES
from ml.signatures.cosmic_loader import location
from ml.signatures.sbs96 import LABELS


def test_no_ambiguous_match():
    for rows in ([], [{"id": "SP1"}]*2):
        with pytest.raises(ValueError):
            pcawg.lookup(rows, "id", "SP1")


def test_exact_histology_and_specimen():
    info = {"tumour": "A", "specimen": "SP1"}
    table = (["A::SP10", "A::SP1"], [["7", "2"]], ["A[C>A]A"])
    assert pcawg.published_spectrum(table, info) == {"A[C>A]A": 2}
    with pytest.raises(ValueError):
        pcawg.published_spectrum(table, dict(info, tumour="B"))


@pytest.mark.skipif(not location("GRCh37").exists() or any(
    not (CACHE / key).exists() for key in SOURCES["files"] if key != "genome.fa.gz"),
    reason="requires pinned open PCAWG subset and COSMIC")
def test_pilot():
    table = pcawg.spectra()
    samples = list(pcawg.cohort())
    assert len(samples) == len({s["specimen"] for s, _ in samples}) == 10
    for info, _ in samples:
        counts = pcawg.published_spectrum(table, info)
        assert set(counts) == set(LABELS)
        assert sum(counts.values()) == sum(info["publishedCounts"].values())
        result = pcawg.fit(counts, pcawg.load("GRCh37"))
        out = pcawg.compare(result, info["publishedCounts"])
        json.dumps(out, allow_nan=False)
        assert sum(out["exposures"].values()) == pytest.approx(1)
        assert 0 <= out["labelCosine"] <= 1
