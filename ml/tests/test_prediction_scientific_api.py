from fastapi.testclient import TestClient

from app.scientific_main import app

client = TestClient(app)


def _sample_profile(genes=("TP53", "PIK3CA")):
    return {
        "schemaVersion": "1.0.0",
        "profileId": "profile:test-1",
        "sampleMetadata": [
            {
                "sampleId": "SYNTH_01",
                "genomeBuild": "GRCh37",
                "sequencingType": "WES",
                "tumourPurity": 0.7,
                "cancerType": "breast",
            }
        ],
        "mutations": [
            {
                "mutationId": f"mut_{i}",
                "sampleId": "SYNTH_01",
                "gene": gene,
                "chromosome": "17",
                "position": 7577120 + i,
                "endPosition": 7577120 + i,
                "referenceAllele": "C",
                "alternateAllele": "T",
                "genomeBuild": "GRCh37",
                "variantType": "SBS",
                "filters": ["PASS"],
                "vaf": 0.4,
                "referenceReadCount": 60,
                "alternateReadCount": 40,
                "totalCopyNumber": 2,
                "minorCopyNumber": 1,
                "consequence": "missense_variant",
                "proteinChange": None,
            }
            for i, gene in enumerate(genes)
        ],
        "copyNumberSegments": [],
    }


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
