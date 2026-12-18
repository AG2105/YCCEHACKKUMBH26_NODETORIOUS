import json

from app.core.config import settings


def test_cors(client):
    origin = settings.allowed_origins.split(",")[0]
    if origin:
        headers = client("/health", headers={"Origin": origin})[2]
        assert headers["access-control-allow-origin"] == origin
    headers = client("/health", headers={"Origin": "https://blocked.invalid"})[2]
    assert "access-control-allow-origin" not in headers


def test_valid_batch_pending(client):
    row = {"sample_id": "synthetic", "chromosome": "1", "position": 7, "end_position": 7,
               "genome_build": "GRCh38", "reference_allele": "A", "alternate_allele": "T"}
    code, data, _ = client(
        "/api/v1/analyze", "POST", json.dumps({"mutations": [row]}).encode(),
        {"Content-Type": "application/json"},
    )
    assert code == 501 and "detail" in data


def test_openapi_contract(client):
    paths = client("/openapi.json")[1]["paths"]
    methods = [item["post"] for item in paths.values() if "post" in item]
    assert len(methods) == 7
    for path, item in paths.items():
        if "post" not in item:
            continue
        if path.endswith("signatures/analyze"):
            assert "200" in item["post"]["responses"]
        else:
            assert {"501", "503"} <= set(item["post"]["responses"])
            assert "200" not in item["post"]["responses"]


def test_reference_integrity(tmp_path, monkeypatch):
    import hashlib
    import io
    from unittest.mock import Mock

    import pytest
    from scripts import download_references as download

    opener = Mock()
    opener.open.side_effect = lambda *a, **kw: io.BytesIO(b"synthetic")
    monkeypatch.setattr(download, "build_opener", lambda *a: opener)
    target = tmp_path / "fixture.tsv"
    digest = hashlib.sha256(b"synthetic").hexdigest()
    with pytest.raises(ValueError):
        download.fetch("https://example.invalid", "0" * 64, target)
    assert not target.exists()
    download.fetch("https://example.invalid", digest, target)
    assert target.read_bytes() == b"synthetic"
    with pytest.raises(FileExistsError):
        download.fetch("https://example.invalid", digest, target)
