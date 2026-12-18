import json

import jsonschema
import numpy as np
import pytest

from ml.signatures.benchmark import benchmark
from ml.signatures.cli import analyze
from ml.signatures.cosmic_loader import load, location, parse_matrix
from ml.signatures import decomposition
from ml.signatures.decomposition import fit
from ml.signatures.input_parser import records
from ml.signatures.sbs96 import BUILDS, LABELS, category, profile
from ml.signatures.schemas import SCHEMA

BUILD = "GRCh38"
real = pytest.mark.skipif(not location(BUILD).exists(), reason="download COSMIC v3.6 GRCh38")


@pytest.fixture
def fasta(tmp_path, monkeypatch):
    monkeypatch.setitem(BUILDS, BUILD, 5)
    path = tmp_path / "tiny.fa"
    path.write_text(">chr1\nACGAT\n>chr2\nACGAT\n")
    return path


def test_wrong_build(fasta):
    with pytest.raises(ValueError, match="length"):
        profile([], fasta, "GRCh37")


def test_labels():
    assert len(set(LABELS)) == len(LABELS) == 96
    assert LABELS[::16] == [f"A[{s}]A" for s in ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]]
    assert LABELS[1] == "A[C>A]C" and LABELS[-1] == "T[T>G]T"
    assert category("CGA", "A") == "T[C>T]G"


def test_vcf(tmp_path, fasta):
    path = tmp_path / "a.vcf"
    path.write_text("#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n"
                    "2\t2\tm1\tC\tT,A,CA\t.\tPASS\t.\n"
                    "chr2\t2\tm2\tC\tT\t.\tPASS\t.\n"
                    "2\t3\tm3\tG\tA\t.\tPASS\t.\n"
                    "2\t2\tm4\tG\tA\t.\tPASS\t.\n")
    counts, audit = profile(records(path, BUILD), fasta, BUILD)
    assert counts["A[C>T]G"] == counts["T[C>T]G"] == counts["A[C>A]G"] == 1
    assert audit["nonSBS"][0]["mutationId"] == "m1"
    assert [r["error"] for r in audit["rejected"]] == ["duplicate", "reference allele mismatch"]


def test_maf(tmp_path, fasta):
    path = tmp_path / "a.maf"
    path.write_text("Chromosome\tStart_Position\tReference_Allele\tTumor_Seq_Allele2\tNCBI_Build\n"
                    "2\t2\tC\t-\t38\n2\t3\tG\tT\t38\n")
    _, audit = profile(records(path, BUILD), fasta, BUILD)
    assert audit["nonSBSCount"] == audit["acceptedCount"] == 1


def test_invalid(tmp_path, fasta):
    path = tmp_path / "a.json"
    row = {"chromosome": "2", "position": 2, "referenceAllele": "C", "alternateAllele": "T"}
    path.write_text(json.dumps([{}, dict(row, position=0), dict(row, genomeBuild="other"),
                                dict(row, alternateAllele="N"), dict(row, position=8), row]))
    _, audit = profile(records(path, BUILD), fasta, BUILD)
    assert audit["rejectedCount"] == 5 and audit["acceptedCount"] == 1


def test_fit():
    rows = [f"{label},{int(i==0)},{int(i==1)}" for i, label in enumerate(LABELS)]
    data = ("Type,SBS1,SBS2\n" + "\n".join(reversed(rows))).encode()
    ids, matrix = parse_matrix(data)
    ref = ids, matrix, {}
    counts = dict.fromkeys(LABELS, 0)
    assert fit(counts, ref)["reconstruction"]["cosineSimilarity"] is None
    counts.update({LABELS[0]: 3, LABELS[1]: 7})
    weights = [s["exposure"] for s in fit(counts, ref)["signatures"]]
    assert np.allclose(weights, [.3, .7]) and min(weights) >= 0 and sum(weights) == 1
    with pytest.raises(ValueError):
        parse_matrix(data.replace(b",1,", b",-1,"))


@pytest.mark.parametrize("method", [{}, {"sparse": True}, {"select": True}])
def test_multinomial_exposure_bootstrap_refits_selected_method(method):
    ids = ["SBS1", "SBS2", "SBS3", "SBS4"]
    ref = ids, np.eye(96, len(ids)), {}
    counts = dict(zip(LABELS, [56, 40, 4, *([0] * 93)], strict=True))
    nominal = fit(counts, ref, **method)
    result = fit(counts, ref, bootstrap=True, **method)
    uncertainty = result.pop("exposureUncertainty")
    assert result == nominal
    assert (uncertainty["resamples"], uncertainty["seed"], uncertainty["confidenceLevel"]) == (200, 42, .95)
    draws = np.random.default_rng(42).multinomial(100, np.fromiter(counts.values(), float) / 100, size=200)
    exposures = np.array([[row["exposure"] for row in fit(dict(zip(LABELS, draw, strict=True)), ref, **method)["signatures"]]
                          for draw in draws])
    np.testing.assert_allclose([row["lower"] for row in uncertainty["signatures"].values()], np.quantile(exposures,.025,axis=0))
    np.testing.assert_allclose([row["upper"] for row in uncertainty["signatures"].values()], np.quantile(exposures,.975,axis=0))
    np.testing.assert_allclose([row["stability"] for row in uncertainty["signatures"].values()], (exposures>0).mean(axis=0))
    assert uncertainty["signatures"]["SBS4"] == {"lower":0,"upper":0,"stability":0}
    if method.get("sparse"):
        assert nominal["signatures"][2]["exposure"] == 0
        assert 0 < uncertainty["signatures"]["SBS3"]["stability"] < 1


@real
def test_schema(tmp_path, fasta):
    path = tmp_path / "a.json"
    path.write_text("[]")
    result = analyze(path, BUILD, fasta, BUILD)
    jsonschema.validate(json.loads(json.dumps(result, allow_nan=False)), SCHEMA)
    assert result["qualityWarnings"]
    with pytest.raises(ValueError):
        analyze(path, BUILD, fasta, "GRCh37")


def test_failed_bootstrap_refit_leaves_the_nominal_fit_intact(monkeypatch):
    ref = ["SBS1", "SBS2"], np.eye(96, 2), {}
    counts = dict.fromkeys(LABELS, 0) | {LABELS[0]: 9, LABELS[1]: 1}
    nominal = fit(counts, ref)
    solver = decomposition.nnls
    calls = 0

    def fails_after_nominal(matrix, values):
        nonlocal calls
        calls += 1
        if calls > 1:
            raise RuntimeError("NNLS failed to converge")
        return solver(matrix, values)

    monkeypatch.setattr(decomposition, "nnls", fails_after_nominal)
    result = fit(counts, ref, bootstrap=True)
    assert "bootstrap refit failed" in result.pop("exposureUncertaintyWarning")
    assert result == nominal


@real
def test_benchmark():
    result = benchmark()
    assert result == benchmark()
    assert len(result["samples"]) == 180
    assert len(load(BUILD)[0]) == 101
    assert all(0 <= s["cosine"] <= 1 for s in result["samples"])
