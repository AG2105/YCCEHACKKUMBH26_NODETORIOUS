from pathlib import Path

import pytest
from app.core.config import Settings, settings
from app.core.constants import ROOT, VERSION
from app.core.exceptions import ResourceUnavailable
from app.main import handle_error
from pydantic import ValidationError


@pytest.mark.parametrize("url", ["/health", "/api/v1/health"])
def test_health(client, url):
    code, body, _ = client(url)
    assert code == 200
    assert body == {"status": "ok", "version": VERSION}


def test_docs(client):
    assert b"SwaggerUIBundle" in client("/docs")[1]
    assert "/api/v1/status" in client("/openapi.json")[1]["paths"]


def test_inventory(client, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "model_dir", tmp_path)
    ref = tmp_path / "reference" / "cosmic"
    ref.mkdir(parents=True)
    (ref / ".gitkeep").write_text("ignored")
    code, data, _ = client("/api/v1/status")
    assert code == 200 and not any(data["engines"].values())
    assert not any(data["references"].values()) and not data["checkpoints"]
    (ref / "tiny.tsv").write_text("synthetic")
    assert client("/api/v1/status")[1]["references"]["cosmic"]


def test_config(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    env = Path("test.env")
    env.write_text("ML_PORT=8081\nML_DATA_DIR=other\n")
    monkeypatch.delenv("ML_DATA_DIR", raising=False)
    monkeypatch.delenv("ML_PORT", raising=False)
    config = Settings(_env_file=env)
    assert config.data_dir == ROOT / "other"
    assert config.port == 8081
    monkeypatch.setenv("ML_PORT", "99999")
    with pytest.raises(ValidationError):
        Settings(_env_file=env)


@pytest.mark.parametrize("path", [
    "analyze",
    "pathways/analyze",
    "predictions/subtype",
    "clones/reconstruct",
    "simulation/resistance",
    "evidence/search",
])
def test_pending(client, path):
    code, data, _ = client("/api/v1/" + path, "POST")
    assert code == 501 and "not implemented" in data["detail"]
    assert set(data) == {"detail"}


def test_private_input(client):
    code, data, _ = client("/api/v1/analyze", "POST", b'{"private":"secret"}',
                           {"Content-Type": "application/json"})
    assert code == 422 and "secret" not in str(data)


def test_missing_resource():
    import asyncio

    response = asyncio.run(handle_error(None, ResourceUnavailable("private")))
    assert response.status_code == 503 and b"private" not in response.body


def test_signature_adapter_requires_canonical_input(client):
    assert client("/api/v1/signatures/analyze", "POST")[0] == 422
