import hashlib
import io

import pytest

from scripts import prepare_vercel_resources as resources


def test_resource_paths_cannot_escape_data_directories(tmp_path, monkeypatch):
    monkeypatch.setattr(resources, "ROOT", tmp_path)
    for path in ("ml/data/reference/../../../app/main.py", "/tmp/asset", "api/scientific.py"):
        with pytest.raises(ValueError):
            resources.target_path(path)


def test_resource_is_published_only_after_exact_size_and_hash_verification(tmp_path, monkeypatch):
    monkeypatch.setattr(resources, "ROOT", tmp_path)
    payload = b"verified-reference"

    def response(*_args, **_kwargs):
        stream = io.BytesIO(payload)
        stream.url = "https://reference.example/asset"
        return stream

    monkeypatch.setattr(resources, "urlopen", response)
    spec = {"path": "ml/data/reference/asset.txt", "url": "https://reference.example/asset",
            "bytes": len(payload), "sha256": "0" * 64}
    with pytest.raises(ValueError, match="checksum"):
        resources.download(spec)
    target = tmp_path / spec["path"]
    assert not target.exists()
    spec["sha256"] = hashlib.sha256(payload).hexdigest()
    resources.download(spec)
    assert target.read_bytes() == payload
    assert sorted(item.name for item in target.parent.iterdir()) == ["asset.txt"]
