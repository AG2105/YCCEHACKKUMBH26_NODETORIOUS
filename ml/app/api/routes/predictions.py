from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.common import Error
from app.schemas.prediction import Features, Prediction

router = APIRouter(tags=["predictions"])


@router.post(
    "/predictions/subtype",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def predictions_subtype(payload: Features | None = None) -> Prediction:
    """Reserved for Prediction. TODO require input and enable success after validation."""
    raise EnginePending("predictions")
