from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.mutation import MutationBatch
from app.schemas.signature import SignatureResult
from app.schemas.common import Error

router = APIRouter(tags=["signatures"])


@router.post(
    "/signatures/analyze",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def signatures_analyze(payload: MutationBatch | None = None) -> SignatureResult:
    """Reserved for SignatureResult. TODO require input and enable success after validation."""
    raise EnginePending("signatures")
