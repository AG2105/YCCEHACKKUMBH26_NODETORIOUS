import copy
import json
from pathlib import Path

from app.scientific_main import app
from fastapi.testclient import TestClient
from pyfaidx import Fasta

from ml.prediction import competition_model as model
from ml.prediction import maf_inference as panel
from ml.signatures import sbs96

client = TestClient(app)
FIXTURE = (
    Path(__file__).resolve().parents[2]
    / "contracts/fixtures/ProfileAnalysisRequest.valid.json"
)


def request():
    payload = json.loads(FIXTURE.read_bytes())
    sample = payload["profile"]["sampleMetadata"][0]
    sample["sequencingType"] = "WGS"
    sample["metadata"]["med03"] = {"somaticOnly": True, "provenance": "synthetic test"}
    return payload


def test_legacy_prediction_requires_verified_panel_context():
    payload = request()
    for path in (
        "/api/v1/models/metabric-0.1.0/predict",
        "/api/v1/models/metabric-0.1.0/counterfactual",
    ):
        response = client.post(path, json=payload)
        assert response.status_code == 422
        assert "classProbabilities" not in response.json()
    assert client.post("/api/v1/prediction/predict", json=payload).status_code == 404


def test_wgs_research_explicitly_abstains():
    response = client.post(
        "/api/v2/tumor-research/analyze", json={"request": request(), "network": False}
    )
    assert response.status_code == 200, response.text
    stages = response.json()["data"]["stages"]
    assert stages["prediction"]["status"] == "prediction_unavailable"
    assert stages["prediction"]["data"] is None
    assert stages["string_influence"]["status"] == "skipped"
    bad = copy.deepcopy(request())
    del bad["profile"]["caseId"]
    assert (
        client.post(
            "/api/v2/tumor-research/analyze", json={"request": bad, "network": False}
        ).status_code
        == 422
    )


def test_missing_attestation_does_not_invent_somatic_status():
    payload = request()
    payload["profile"]["sampleMetadata"][0]["metadata"] = {}
    response = client.post(
        "/api/v2/tumor-research/analyze", json={"request": payload, "network": False}
    )
    assert response.status_code == 200
    assert response.json()["data"]["stages"]["sbs96_spectrum"]["reasons"] == [
        "somatic_provenance_required"
    ]


def test_eligible_panel_probability_matches_saved_model(tmp_path, monkeypatch):
    fasta = tmp_path / "synthetic.fa"
    fasta.write_text(">1\nAACCGGTTAA\n", encoding="ascii")
    with Fasta(str(fasta)):
        pass
    monkeypatch.setitem(sbs96.BUILDS, "GRCh37", 10)
    monkeypatch.setenv("REFERENCE_FASTA_GRCH37", str(fasta))
    artifact = model.load(model.ARTIFACT, expected_sha256=panel.SHA256)
    payload = request()
    profile = payload["profile"]
    profile["sampleMetadata"][0].update(
        genomeBuild="GRCh37",
        sampleType="PRIMARY",
        sequencingType="PANEL",
        cancerType="breast",
    )
    profile["sampleMetadata"][0]["metadata"]["med03"].update(
        assay="METABRIC_173",
        reportComplete=True,
        annotationSource="Synthetic coding annotation",
        callableGenes=artifact["featureSpec"]["genes"],
    )
    profile["mutations"][0].update(
        genomeBuild="GRCh37",
        chromosome="1",
        position=3,
        endPosition=3,
        gene="TP53",
        consequence="Missense_Mutation",
    )
    profile["copyNumberSegments"] = []
    profile["sourceFiles"][0].update(format="MAF", genomeBuild="GRCh37")
    expected = model.predict(["TP53"], assay="METABRIC_173", artifact=artifact)
    response = client.post(
        "/api/v2/tumor-research/analyze", json={"request": payload, "network": False}
    )
    assert response.status_code == 200, response.text
    stage = response.json()["data"]["stages"]["prediction"]
    assert stage["status"] == "completed", stage
    assert stage["data"]["basal_probability"] == expected["basalProbability"]
    assert stage["data"]["explanation"]["counterfactual_status"] == "unsupported"
    legacy = client.post("/api/v1/models/metabric-0.1.0/predict", json=payload)
    assert legacy.status_code == 200, legacy.text
