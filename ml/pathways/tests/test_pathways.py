import json
from math import comb

import pytest

from contracts.python.validate import validate_contract
from ml.pathways.cli import canonical, parse_input
from ml.pathways.engine import analyze
from ml.pathways.references import DATA, PINS, Reference, load, verify

# Abstract sets only for verifying arithmetic and validation.
TOY = Reference(
    set("ABCDEFGX"),
    {
        "one": ("first", set("ABC")),
        "two": ("second", set("DEFG")),
        "three": ("third", set("AB")),
    },
    [],
    [],
)


def test_inclusive_upper_tail_and_bh():
    result = analyze(["A", "B"], TOY)
    rows = {row["pathwayId"]: row for row in result["pathways"]}
    assert result["backgroundSize"] == 7
    assert rows["one"]["pValue"] == pytest.approx(comb(3, 2) / comb(7, 2))
    assert rows["three"]["pValue"] == pytest.approx(1 / 21)
    assert rows["two"]["overlap"] == 0
    assert rows["two"]["pValue"] == rows["two"]["qValue"] == 1
    assert rows["three"]["qValue"] == pytest.approx(3 / 21)
    assert rows["one"]["qValue"] == pytest.approx(3 / 21 * 3 / 2)


def test_ties_and_cumulative_minimum():
    result = analyze(["A", "D"], TOY)
    assert [r["qValue"] for r in result["pathways"]] == pytest.approx([18 / 21] * 3)
    tied = Reference(set("ABCD"), {"B": ("beta", {"A"}), "A": ("alpha", {"A"})}, [], [])
    hits = analyze(["A"], tied, list("ABCD"))["pathways"]
    assert [r["pathwayId"] for r in hits] == ["A", "B"]
    assert [r["qValue"] for r in hits] == pytest.approx([0.25, 0.25])


@pytest.mark.parametrize(
    "genes", [[], None, "A", ["a"], [" A"], [1], ["HGNC:1"], ["X"], list("ABCDEFG")]
)
def test_invalid_query(genes):
    with pytest.raises(ValueError):
        analyze(genes, TOY)


@pytest.mark.parametrize(
    "background", [[], ["A"], ["B", "C"], ["A", "unknown"], "ABC", ["A", "B"]]
)
def test_invalid_background(background):
    with pytest.raises(ValueError):
        analyze(["A"], TOY, background)


def test_duplicate_and_unmapped_handling():
    a = analyze(["A", "B", "X", "B"], TOY)
    assert a == analyze(["X", "B", "B", "A"], TOY)
    assert a["mappedGenes"] == ["A", "B"] and a["unmappedGenes"] == ["X"]
    assert a["duplicateGenes"] == ["B"] and a["querySize"] == 2
    b = analyze(["A", "X"], TOY, ["X", "B", "C", "A", "D", "D"])
    assert (b["querySize"], b["backgroundSize"]) == (2, 5)
    assert b["duplicateBackgroundGenes"] == ["D"]
    assert b["unannotatedBackgroundGenes"] == ["X"]


@pytest.mark.parametrize(
    "payload",
    [{"genes": ["A"], "universe": None}, {"genes": ["A"], "universee": []}, {}],
)
def test_input_shape(payload):
    with pytest.raises(ValueError):
        parse_input(payload)


def test_corruption(tmp_path):
    bad = tmp_path / "invalid"
    bad.write_bytes(b"")
    with pytest.raises(ValueError, match="Checksum"):
        verify(bad, PINS["reactome.zip"])


@pytest.mark.skipif(
    not (DATA / "manifest.json").exists(), reason="run pathway download first"
)
def test_official_reactome():
    reference = load()
    genes = ["BRCA1", "BRCA2", "RAD51", "PALB2", "BARD1", "RAD51C", "RAD51D"]
    result = analyze(genes, reference)
    assert result == analyze(genes[::-1], reference)
    assert result["mappedGenes"] == sorted(genes)
    assert result["sources"][0]["database"] == "Reactome"
    for row in result["pathways"]:
        assert row["pathwayId"].startswith("R-HSA-")
        assert row["overlap"] == len(row["affectedGenes"])
        assert 0 <= row["pValue"] <= row["qValue"] <= 1
    with pytest.raises(ValueError, match="Unapproved"):
        analyze(["brca1"], reference)
    payload = canonical(result, "test")
    assert payload["pathways"]
    assert all(row["disruptionScore"] is None for row in payload["pathways"])
    assert not validate_contract(
        "PathwayResult", json.loads(json.dumps(payload, allow_nan=False))
    )
