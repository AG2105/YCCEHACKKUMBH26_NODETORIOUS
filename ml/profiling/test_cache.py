"""Cache isolation and equivalence against verified source data, without training."""

import json
import os
import shutil
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
from sklearn.linear_model import LogisticRegression

from ml.pathways import references
from ml.pathways.engine import analyze
from ml.prediction import inference
from ml.prediction.counterfactual import counterfactual
from ml.signatures import cosmic_loader as cosmic

from .benchmark import digest, panel_record

HERE = Path(__file__).parent
BASELINE_SHA = "80e9486636da4d6fca25977e371d377f510b0375b7d2554b65b23d2baa07a149"


def test_manifest_and_prediction():
    raw = (HERE / "baseline.json").read_text(encoding="utf8")
    import hashlib

    assert hashlib.sha256(raw.encode()).hexdigest() == BASELINE_SHA
    assert json.loads(raw)["resources"]["model"]["sha256"] == inference.DIGEST
    expected = json.loads((HERE / "performance.json").read_text())["before"]
    inference._cached.cache_clear()
    with patch.object(
        LogisticRegression, "fit", side_effect=AssertionError("retraining")
    ):
        r = panel_record()
        for name, fn in [
            ("predict", inference.predict),
            ("counterfactual", counterfactual),
        ]:
            assert digest(fn(r)) == expected[name]["outputSHA256"]
            assert digest(fn(r)) == expected[name]["outputSHA256"]
    model = inference.load_model()
    model["coefficients"].clear()
    model["source"]["pins"].clear()
    assert digest(inference.load_model()) == expected["model"]["outputSHA256"]


def corrupt(path):
    times = path.stat()
    data = path.read_bytes()
    path.write_bytes(bytes([data[0] ^ 1]) + data[1:])
    os.utime(path, ns=(times.st_atime_ns, times.st_mtime_ns))


def test_model_content_and_pin(monkeypatch, tmp_path):
    copy = tmp_path / "panel.json"
    shutil.copyfile(inference.MODEL, copy)
    monkeypatch.setattr(inference, "MODEL", copy)
    model = inference.load_model()
    copy.write_bytes(copy.read_bytes().replace(b"0.432669", b"0.532669"))
    with pytest.raises(ValueError, match="integrity"):
        inference.load_model()
    copy.write_text(json.dumps(model))
    monkeypatch.setattr(inference, "DIGEST", "invalid")
    with pytest.raises(ValueError, match="integrity"):
        inference.load_model()


@pytest.mark.parametrize("build", ["GRCh37", "GRCh38"])
def test_cosmic(build, monkeypatch):
    path = cosmic.location(build)
    if not path.exists():
        pytest.skip("download COSMIC")
    data = path.read_bytes()
    expected_ids, expected = cosmic.parse_matrix(data)
    ids, matrix, meta = cosmic.load(build)
    matrix[:] = 0
    ids.clear()
    meta.clear()
    ids, matrix, meta = cosmic.load(build)
    np.testing.assert_array_equal(expected, matrix)
    assert expected_ids == ids and meta["genomeBuild"] == build
    with pytest.raises(ValueError, match="SHA256"):
        cosmic.load(build, b"x" + data[1:])
    monkeypatch.setitem(cosmic.MANIFEST["sha256"], build, "invalid")
    with pytest.raises(ValueError, match="SHA256"):
        cosmic.load(build)


@pytest.mark.skipif(
    not (references.DATA / "manifest.json").exists(), reason="download pathway data"
)
def test_pathway_cache(tmp_path):
    for name in [*references.PINS, "manifest.json"]:
        shutil.copyfile(references.DATA / name, tmp_path / name)
    ref = references.load(tmp_path)
    genes = ["BRCA1", "BRCA2", "RAD51", "PALB2", "BARD1", "RAD51C", "RAD51D"]
    expected = analyze(genes, ref)
    ref.approved.clear()
    ref.pathways["R-HSA-73894"][1].clear()
    ref.excluded.append("contamination")
    ref.sources[0].clear()
    actual = analyze(genes, references.load(tmp_path))
    assert "BRCA1" in references.load(tmp_path).approved
    assert "contamination" not in actual["excludedReferenceSymbols"]
    assert actual["sources"][0]["database"] == "Reactome"
    assert actual["pathways"] == expected["pathways"]
    assert len(actual["pathways"]) == 2722
    corrupt(tmp_path / "reactome.zip")
    with pytest.raises(ValueError, match="Checksum"):
        references.load(tmp_path)
