"""Param's canonical service. Run on port 8002 per the merged team plan."""
from datetime import UTC, datetime
from re import fullmatch
from typing import Annotated, Any
from uuid import uuid4

from fastapi import Body, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.constants import VERSION
from app.core.exceptions import MissingJointObservations, ResourceUnavailable
from app.services.clonal_analysis import infer, phylogeny, resistance
from app.services.clonal_simulation import simulate
from app.services.contract_validation import validate

app = FastAPI(title="OncoTrace clonal research service", version=VERSION)


@app.middleware("http")
async def correlation(request: Request, call_next):
    value = request.headers.get("X-Request-ID", "")
    request.state.request_id = value if fullmatch(r"[A-Za-z0-9_-]{1,64}", value) else str(uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = request.state.request_id
    return response


@app.exception_handler(ValueError)
@app.exception_handler(RequestValidationError)
@app.exception_handler(ResourceUnavailable)
@app.exception_handler(Exception)
async def error(request: Request, exc: Exception):
    if isinstance(exc, ResourceUnavailable):
        status, code, message = 503, "SERVICE_UNAVAILABLE", "Required biological input unavailable"
        if isinstance(exc, MissingJointObservations):
            message = "Joint clustering needs at least one sample with alternate counts and positive depth at every represented locus."
    elif isinstance(exc, (ValueError, RequestValidationError)):
        status, code, message = 422, "VALIDATION_ERROR", "Invalid or unsupported biological input"
    else:
        status, code, message = 500, "INTERNAL_ERROR", "Computation failed"
    return JSONResponse({
        "schemaVersion": "1.0.0",
        "error": {"code": code, "message": message, "details": []},
        "requestId": getattr(request.state, "request_id", str(uuid4())),
    }, status_code=status)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "schemaVersion": "1.0.0", "status": "ok", "service": "clonal-ml",
        "version": VERSION, "timestamp": datetime.now(UTC).isoformat(),
    }


def execute(payload, input_contract, output_contract, operation):
    validate(input_contract, payload)
    result = operation(payload)
    # Invalid producer output is an internal error, not a caller validation error.
    try:
        validate(output_contract, result)
    except ValueError as exc:
        raise RuntimeError("Producer contract failure") from exc
    return result


@app.post("/clonality/infer")
def clonality(payload: Annotated[dict[str, Any], Body()]):
    return execute(payload, "ProfileAnalysisRequest", "ClonalResult", infer)


@app.post("/phylogeny/reconstruct")
def reconstruct(payload: Annotated[dict[str, Any], Body()]):
    return execute(payload, "ClonalRequest", "ClonalResult", phylogeny)


@app.post("/clonality/joint-report")
def joint_report(payload: Annotated[dict[str, Any], Body()]):
    from app.core.config import settings
    from app.services.joint_clonality import report
    validate("ProfileAnalysisRequest", payload)
    output = report(payload, settings.random_seed)
    validate("ClonalResult", output["result"])
    return output


@app.post("/resistance/forecast")
def forecast(payload: Annotated[dict[str, Any], Body()]):
    return execute(payload, "ResistanceRequest", "ResistanceResult", resistance)


@app.post("/simulation/run")
def run_simulation(payload: Annotated[dict[str, Any], Body()]):
    return execute(payload, "SimulationRequest", "SimulationResult", simulate)
