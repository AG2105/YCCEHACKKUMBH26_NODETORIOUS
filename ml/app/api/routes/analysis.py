from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.analysis import Analysis
from app.schemas.common import Error
from app.schemas.mutation import MutationBatch

router = APIRouter(tags=["analysis"])


@router.post(
    "/analyze",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def analyze(payload: MutationBatch | None = None) -> Analysis:
    """Reserved for Analysis. TODO require input and enable success after validation."""
    raise EnginePending("analysis")
