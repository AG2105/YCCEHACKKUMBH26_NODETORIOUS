from typing import Annotated

"""Canonical signature/pathway service, port 8001; no stub prediction routes."""
from datetime import UTC, datetime

from fastapi import Body, FastAPI
from fastapi.exceptions import RequestValidationError

from app.clonal_main import correlation, error
from app.core.exceptions import ResourceUnavailable
from app.services.pathway_adapter import analyze as pathways
from app.services.prediction_adapter import run_counterfactual, run_prediction
from app.services.signature_adapter import analyze as signatures
from app.services.signature_adapter import capabilities

app = FastAPI(title="MED-03 scientific adapters", version="1.0.0")
app.middleware("http")(correlation)
for exception in (ValueError, RequestValidationError, ResourceUnavailable, Exception):
    app.exception_handler(exception)(error)


@app.get("/health")
def health():
    return {"schemaVersion": "1.0.0", "status": "ok", "service": "signature-pathway-ml",
            "version": "1.0.0", "timestamp": datetime.now(UTC).isoformat()}


@app.get("/capabilities")
def available():
    return capabilities()


@app.post("/api/v1/signatures/analyze")
def signature_analysis(payload: Annotated[dict, Body()]):
    return signatures(payload)


@app.post("/api/v1/pathways/analyze")
def pathway_analysis(payload: Annotated[dict, Body()]):
    return pathways(payload)


@app.post("/api/v1/prediction/predict")
def prediction_analysis(payload: Annotated[dict, Body()]):
    return run_prediction(payload)


@app.post("/api/v1/counterfactual/analyze")
def counterfactual_analysis(payload: Annotated[dict, Body()]):
    return run_counterfactual(payload)
