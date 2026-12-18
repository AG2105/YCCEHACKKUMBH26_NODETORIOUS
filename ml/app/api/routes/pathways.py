from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.mutation import MutationBatch
from app.schemas.pathway import PathwayResult
from app.schemas.common import Error

router = APIRouter(tags=["pathways"])


@router.post(
    "/pathways/analyze",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def pathways_analyze(payload: MutationBatch | None = None) -> PathwayResult:
    """Reserved for PathwayResult. TODO require input and enable success after validation."""
    raise EnginePending("pathways")
