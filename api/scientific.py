"""Vercel ASGI entrypoint for the existing scientific service."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ml"))

from app.scientific_main import app as scientific  # noqa: E402
from app.serverless import service_app  # noqa: E402

app = service_app(scientific, "scientific")
