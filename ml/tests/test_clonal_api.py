import json
from pathlib import Path

from app.services.contract_validation import validate
from test_clones import profile_request
from test_simulation import scenario

FIXTURES = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def post(client, path, body, headers=None):
    return client(path, "POST", json.dumps(body).encode(),
                  {"Content-Type": "application/json"} | (headers or {}))


def test_health(clonal_client):
    code, body, _ = clonal_client("/health")
    assert code == 200
    validate("ServiceHealth", body)


def test_clonality(clonal_client):
    code, body, headers = post(clonal_client, "/clonality/infer", profile_request(),
                               {"X-Request-ID": "synthetic-request"})
    assert code == 200
    validate("ClonalResult", body)
    assert headers["X-Request-ID"] == "synthetic-request"


def test_missing_purity(clonal_client):
    request = profile_request()
    request["profile"]["sampleMetadata"][0]["tumourPurity"] = None
    code, body, _ = post(clonal_client, "/clonality/infer", request)
    assert code == 503
    validate("ServiceError", body)


def test_invalid_no_input_echo(clonal_client):
    code, body, _ = post(clonal_client, "/clonality/infer", {"private": "synthetic-secret"})
    assert code == 422
    validate("ServiceError", body)
    assert "synthetic-secret" not in json.dumps(body)


def test_resistance_unknown(clonal_client):
    request = json.loads((FIXTURES / "ResistanceRequest.valid.json").read_text())
    request["drugIds"] = ["synthetic:drug1"]
    code, body, _ = post(clonal_client, "/resistance/forecast", request)
    assert code == 200
    validate("ResistanceResult", body)
    assert body["relationships"]
    assert all(row["status"] == "UNKNOWN" and row["score"] is None
               and row["supportingEvidenceIds"] == [] for row in body["relationships"])


def test_simulation(clonal_client):
    code, body, _ = post(clonal_client, "/simulation/run", scenario())
    assert code == 200
    validate("SimulationResult", body)


def test_phylogeny_retains_ambiguity(clonal_client):
    request = json.loads((FIXTURES / "ClonalRequest.valid.json").read_text())
    code, body, _ = post(clonal_client, "/phylogeny/reconstruct", request)
    assert code == 200
    validate("ClonalResult", body)
    assert body["warnings"][-1]["code"] == "ANCESTRY_UNRESOLVED"


def test_nonfinite_input_rejected(clonal_client):
    request = profile_request()
    request["profile"]["mutations"][0]["vaf"] = float("nan")
    code, body, _ = post(clonal_client, "/clonality/infer", request)
    assert code == 422
    validate("ServiceError", body)


def test_invalid_metadata_configuration(clonal_client):
    request = profile_request()
    request["profile"]["sampleMetadata"][0]["metadata"]["clonality"] = []
    code, body, _ = post(clonal_client, "/clonality/infer", request)
    assert code == 422
    validate("ServiceError", body)


def test_missing_multiplicity_not_assumed(clonal_client):
    request = profile_request()
    request["profile"]["sampleMetadata"][0]["metadata"]["clonality"] = {}
    code, body, _ = post(clonal_client, "/clonality/infer", request)
    assert code == 503
    validate("ServiceError", body)
