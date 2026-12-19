"""Vercel ASGI entrypoint for the existing clonal service."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ml"))

from app.clonal_main import app as clonal  # noqa: E402
from app.serverless import service_app  # noqa: E402

app = service_app(clonal, "clonal")
