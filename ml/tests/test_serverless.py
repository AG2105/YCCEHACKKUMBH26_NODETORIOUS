"""Exercise the actual ASGI boundary without needing a network listener."""
import asyncio
import json
import importlib

import pytest
from fastapi import FastAPI

from app.serverless import ServiceGateway, service_app


def call(application, path, token=None):
    messages = []
    consumed = False

    async def receive():
        nonlocal consumed
        if not consumed:
            consumed = True
            return {"type": "http.request", "body": b"", "more_body": False}
        await asyncio.sleep(60)

    async def send(message):
        messages.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
             "method": "GET", "path": path, "raw_path": path.encode(), "query_string": b"",
             "scheme": "https", "server": ("test", 443), "client": ("test", 1234),
             "root_path": "", "headers": [(b"x-ml-service-token", token.encode())] if token else []}
    asyncio.run(application(scope, receive, send))
    return messages


@pytest.mark.parametrize("service", ["scientific", "clonal"])
def test_gateway_authenticates_both_rewritten_and_direct_paths(monkeypatch, service):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "internal-secret")
    application = FastAPI()

    @application.get("/health")
    def health():
        return {"status": "ok", "service": service}

    gateway = service_app(application, service)
    for prefix in (f"/internal/{service}", f"/api/{service}"):
        denied = call(gateway, prefix + "/health")
        assert denied[0]["status"] == 401
        messages = call(gateway, prefix + "/health", "internal-secret")
        assert messages[0]["status"] == 200
        payload = b"".join(item.get("body", b"") for item in messages)
        assert json.loads(payload)["service"] == service
    monkeypatch.delenv("ML_SERVICE_TOKEN")
    assert call(gateway, "/health", "internal-secret")[0]["status"] == 401


def test_gateway_streams_large_results_without_content_length(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "internal-secret")
    application = FastAPI()

    @application.get("/result")
    def result():
        return {"data": "x" * 5_000_000}

    messages = call(ServiceGateway(application, "scientific"),
                    "/internal/scientific/result", "internal-secret")
    assert b"content-length" not in dict(messages[0]["headers"])
    parts = [item for item in messages if item["type"] == "http.response.body"]
    assert len(parts) > 2
    assert max(len(item["body"]) for item in parts) <= 65536
    assert len(json.loads(b"".join(item["body"] for item in parts))["data"]) == 5_000_000


@pytest.mark.parametrize("module,service", [("api.scientific", "signature-pathway-ml"),
                                            ("api.clonal", "clonal-ml")])
def test_deployed_entrypoints_load_and_keep_canonical_health(monkeypatch, module, service):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "internal-secret")
    application = importlib.import_module(module).app
    assert isinstance(application, FastAPI)
    prefix = "scientific" if module.endswith("scientific") else "clonal"
    messages = call(application, f"/internal/{prefix}/health", "internal-secret")
    assert messages[0]["status"] == 200
    payload = json.loads(b"".join(item.get("body", b"") for item in messages))
    assert payload["service"] == service
