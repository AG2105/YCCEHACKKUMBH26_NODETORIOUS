from app.scientific_main import app
from fastapi.testclient import TestClient

client = TestClient(app)


def _sample_profile(genes=("TP53", "PIK3CA")):
    import json
    from copy import deepcopy
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    profile = json.loads((root / "contracts/fixtures/MutationProfile.valid.json").read_text())
    sample = profile["sampleMetadata"][0]
    sample.update(genomeBuild="GRCh37", sequencingType="WES", tumourPurity=.7, cancerType="breast")
    template = profile["mutations"][0]
    profile["mutations"] = []
    for index, gene in enumerate(genes):
        mutation = deepcopy(template)
        mutation.update(mutationId=f"synthetic-{index}", gene=gene, chromosome="17", position=7577120 + index,
                        endPosition=7577120 + index, genomeBuild="GRCh37", referenceAllele="C", alternateAllele="T")
        profile["mutations"].append(mutation)
    profile["copyNumberSegments"] = []
    return profile


def test_capabilities_exposes_prediction_and_counterfactuals():
    res = client.get("/capabilities")
    assert res.status_code == 200
    body = res.json()
    assert body["prediction"] is True
    assert body["counterfactuals"] is True


def test_prediction_endpoint_returns_valid_prediction_result():
    res = client.post(
        "/api/v1/prediction/predict",
        json={
            "schemaVersion": "1.0.0",
            "analysisId": "analysis:00000000-0000-4000-8000-000000000001",
            "profile": _sample_profile(["TP53", "PIK3CA"]),
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["schemaVersion"] == "1.0.0"
    assert data["predictedClass"] in {"Basal", "Other"}
    assert len(data["classProbabilities"]) == 2
    feature_ids = {c["featureId"] for c in data["featureContributions"]}
    assert "TP53" in feature_ids
    assert "PIK3CA" in feature_ids


def test_counterfactual_endpoint_returns_crossing_or_no_solution():
    res = client.post(
        "/api/v1/counterfactual/analyze",
        json={
            "analysisId": "analysis:00000000-0000-4000-8000-000000000001",
            "profile": _sample_profile(["PIK3CA"]),
            "maxEdits": 3,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["researchOnly"] is True
    assert data["original"]["predictedClass"] in {"Basal", "Other"}
    assert data["status"] in {"crossed", "no_solution", "unsupported"}
