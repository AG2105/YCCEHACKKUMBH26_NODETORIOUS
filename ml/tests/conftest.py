import json
import socket
import threading
import time
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

import pytest
import uvicorn

from app.main import app


def serve(application):
    """Run the real ASGI service on an ephemeral loopback port."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        base = f"http://127.0.0.1:{sock.getsockname()[1]}"
        config = uvicorn.Config(application, log_config=None, access_log=False, ws="none")
        server = uvicorn.Server(config)
        worker = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        worker.start()
        try:
            for _ in range(500):
                if server.started:
                    break
                time.sleep(0.01)
            assert server.started

            def call(path, method="GET", body=None, headers=None):
                req = Request(base + path, method=method, data=body,
                              headers=headers or {})
                try:
                    response = build_opener(ProxyHandler({})).open(req, timeout=5)
                except HTTPError as exc:
                    response = exc
                with response:
                    data = response.read()
                    if response.headers.get_content_type() == "application/json":
                        data = json.loads(data)
                    return response.status, data, response.headers

            yield call
        finally:
            server.should_exit = True
            worker.join(timeout=5)


@pytest.fixture(scope="session")
def client():
    yield from serve(app)


@pytest.fixture(scope="session")
def clonal_client():
    from app.clonal_main import app as clonal_app
    yield from serve(clonal_app)
