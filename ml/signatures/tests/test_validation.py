import json
from itertools import product
from pathlib import Path

import numpy as np
import pytest

from contracts.python.validate import validate_contract
from ml.signatures.benchmark import identification
from ml.signatures.cli import analyze
from ml.signatures.cosmic_loader import load, location
from ml.signatures.input_parser import records
from ml.signatures.sbs96 import BUILDS, LABELS, category, profile
from ml.signatures.schemas import signature_result

BUILD = "GRCh38"


@pytest.fixture
def genome(tmp_path, monkeypatch):
    monkeypatch.setitem(BUILDS, BUILD, 7)
    path = tmp_path / "tiny.fa"
    path.write_text(">1\nACGATNC\n")
    return path


def test_both_strands():
    channels = Path(__file__).resolve().parents[3] / "contracts/v1/sbs96-channels.json"
    assert LABELS == json.loads(channels.read_text())["channels"]
    complement = dict(zip("ACGT", "TGCA"))
    for l, r, ref, alt in product("ACGT", "ACGT", "CT", "ACGT"):
        if ref != alt:
            label = f"{l}[{ref}>{alt}]{r}"
            assert category(l+ref+r, alt) == label
            assert category("".join(complement[c] for c in r+ref+l), complement[alt]) == label


def test_edges_and_unsupported(tmp_path, genome):
    path = tmp_path / "calls.vcf"
    path.write_text("1\t1\ta\tA\tC\t.\tPASS\t.\n1\t7\tb\tC\tT\t.\tPASS\t.\n"
                    "1\t5\tc\tT\tG\t.\tPASS\t.\n1\t2\td\tC\t<DEL>,*,C],T\t.\tPASS\t.\n"
                    "1\t2\te\tCG\tTT\t.\tPASS\t.\n1\t2\tf\tC\tA\n")
    counts, audit = profile(records(path, BUILD), genome, BUILD)
    assert counts["A[C>T]G"] == sum(counts.values()) == 1
    assert audit["rejectedCount"] == 7 and audit["nonSBSCount"] == 1


@pytest.mark.parametrize("header", ["##sequencingType=WES", "##contig=<ID=1,assembly=GRCh37>",
                                    "#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tA\tB"])
def test_header(tmp_path, header):
    path = tmp_path / "calls.vcf"
    path.write_text(header)
    with pytest.raises(ValueError):
        list(records(path, BUILD))


def test_maf_two_alts(tmp_path, genome):
    path = tmp_path / "calls.maf"
    path.write_text("Chromosome\tStart_Position\tReference_Allele\tTumor_Seq_Allele1\tTumor_Seq_Allele2\n"
                    "1\t2\tC\tT\tA\n")
    assert profile(records(path, BUILD), genome, BUILD)[1]["acceptedCount"] == 2


@pytest.mark.parametrize("metadata", [{"sequencingType": "WES"}, {"sequencingType": "PANEL"},
                                      {"genomeBuild": "GRCh37"}])
def test_context(tmp_path, metadata):
    path = tmp_path / "calls.json"
    path.write_text(json.dumps({"sampleMetadata": [metadata], "mutations": []}))
    with pytest.raises(ValueError):
        list(records(path, BUILD))


@pytest.mark.skipif(not location(BUILD).exists(), reason="requires official matrix")
def test_contract(tmp_path, genome):
    path = tmp_path / "calls.json"
    row = {"chromosome": "1", "position": 2, "referenceAllele": "C", "alternateAllele": "T"}
    for mutations in ([], [row, dict(row, endPosition=3)]):
        path.write_text(json.dumps({"mutations": mutations}))
        result = analyze(path, BUILD, genome, BUILD, sparse=True)
        assert result["mutationCount"] == int(bool(mutations))
        assert result["audit"]["rejectedCount"] == int(bool(mutations))
        assert validate_contract("SignatureResult", result)
        payload = signature_result(result, "audit")
        assert not validate_contract("SignatureResult", json.loads(json.dumps(payload, allow_nan=False)))
        assert sum(payload["sbs96Spectrum"].values()) == result["mutationCount"]
        assert any("unknown" in w["message"] for w in payload["warnings"])
    with pytest.raises(ValueError, match="SHA256"):
        load("GRCh37", location(BUILD).read_bytes())


def test_metrics():
    stats = identification(np.array([.97, .03, 0, 0]), np.array([.85, .01, .1, .04]))
    assert stats["precision"] == stats["recall"] == stats["f1"] == .5
    assert stats["falsePositiveExposure"] == pytest.approx(.14)
    assert stats["topHit"] and not stats["exactSet"]
