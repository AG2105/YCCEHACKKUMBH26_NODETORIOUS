"""Synthetic deterministic validation of scientific integration boundaries."""
import json
from copy import deepcopy
from pathlib import Path

import pytest
from app.core.exceptions import ResourceUnavailable
from app.services.contract_validation import validate
from app.services.pathway_adapter import analyze
from app.services.reference_normalization import ReferenceNormalizer
from app.services.signature_adapter import analyze as signatures
from pyfaidx import Fasta

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def profile():
    return json.loads((ROOT / "contracts/fixtures/MutationProfile.valid.json").read_text())


def test_signature_missing_reference_and_unsupported_assay(profile, monkeypatch):
    profile["sampleMetadata"][0]["sequencingType"] = "WGS"
    for build in ("GRCH37", "GRCH38"):
        monkeypatch.delenv("REFERENCE_FASTA_" + build, raising=False)
    with pytest.raises(ResourceUnavailable):
        signatures({"schemaVersion": "1.0.0", "analysisId": "synthetic", "profile": profile})
    profile["sampleMetadata"][0]["sequencingType"] = "WES"
    with pytest.raises(ValueError, match="WGS"):
        signatures({"schemaVersion": "1.0.0", "analysisId": "synthetic", "profile": profile})


def test_pathway_linearity_and_invalid_edges(profile):
    first = profile["mutations"][0]
    first["gene"] = "TP53"
    second = deepcopy(first)
    second["mutationId"] += "-second"
    second["gene"] = "BRCA1"
    profile["mutations"] = [first, second]
    payload = {"request": {"schemaVersion": "1.0.0", "analysisId": "synthetic", "profile": profile},
               "network": {"nodes": ["TP53", "BRCA1"], "edges": [{"source": "TP53", "target": "BRCA1", "weight": 0.9}],
                           "pathways": [{"pathwayId": "R-HSA-TEST", "name": "SYNTHETIC", "genes": ["TP53"]}],
                           "version": "synthetic-1", "sourceReferences": []}}
    result = analyze(payload)
    validate("PathwayResult", result)
    pathway = result["pathways"][0]
    assert pathway["disruptionScore"] == pytest.approx(0.5)
    assert sum(c["value"] for c in pathway["mutationContributions"]) == pytest.approx(pathway["disruptionScore"], abs=1e-5)
    payload["network"]["edges"][0]["target"] = "UNKNOWN"
    with pytest.raises(ValueError):
        analyze(payload)


def test_reference_normalization_and_original_mapping(tmp_path,monkeypatch):
    from ml.signatures.sbs96 import BUILDS
    monkeypatch.setitem(BUILDS,"GRCh38",7)
    # Tiny genome is a utility test only, never actual tumour signature inference.
    path = tmp_path / "synthetic.fa"
    path.write_text(">1\nCAAAAGT\n")
    Fasta(str(path)).close()
    normalizer = ReferenceNormalizer(path, "GRCh38")
    try:
        deletion = normalizer.normalize("1", 3, "AA", "A", build="GRCh38")
        assert deletion["normalized"] == {"chromosome": "1", "position": 1, "referenceAllele": "CA", "alternateAllele": "C"}
        assert deletion["original"]["position"] == 3
        insertion = normalizer.normalize("1", 3, "-", "A", build="GRCh38", unanchored=True)
        assert insertion["normalized"]["position"] == 1
        with pytest.raises(ValueError, match="mismatch"):
            normalizer.normalize("1", 1, "A", "T", build="GRCh38")
        with pytest.raises(ValueError, match="Assembly"):
            normalizer.normalize("1", 1, "C", "T", build="GRCh37")
    finally:
        normalizer.close()
