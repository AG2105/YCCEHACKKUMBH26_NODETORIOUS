"""Authenticate internal ML calls and preserve paths across Vercel rewrites."""
import hmac
import os

from fastapi import FastAPI


def service_app(application, service):
    """Export a FastAPI instance for Vercel's framework detection."""
    result = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    result.add_middleware(ServiceGateway, service=service)
    result.mount("/", application)
    return result


class ServiceGateway:
    def __init__(self, app, service):
        self.app = app
        self.prefixes = (f"/internal/{service}", f"/api/{service}")

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        secret = os.environ.get("ML_SERVICE_TOKEN", "")
        headers = dict(scope.get("headers", []))
        provided = headers.get(b"x-ml-service-token", b"")
        if not secret or not hmac.compare_digest(provided, secret.encode()):
            await send({"type": "http.response.start", "status": 401,
                        "headers": [(b"content-type", b"application/json")]})
            await send({"type": "http.response.body", "body": b'{"error":"Unauthorized"}'})
            return
        scope = dict(scope)
        for prefix in self.prefixes:
            if scope["path"] == prefix or scope["path"].startswith(prefix + "/"):
                scope["path"] = scope["path"][len(prefix):] or "/"
                scope["raw_path"] = scope["path"].encode()
                break

        async def stream(message):
            # Avoid the buffered-response cap for large canonical results.
            if message["type"] == "http.response.start":
                message = {**message, "headers": [
                    (key, value) for key, value in message.get("headers", [])
                    if key.lower() != b"content-length"
                ]}
            if message["type"] == "http.response.body" and message.get("body"):
                body = message["body"]
                for offset in range(0, len(body), 65536):
                    await send({"type": "http.response.body", "body": body[offset:offset + 65536],
                                "more_body": True})
                message = {**message, "body": b""}
            await send(message)

        await self.app(scope, receive, stream)
