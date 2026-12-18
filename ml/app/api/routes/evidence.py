from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.evidence import Query, Evidence
from app.schemas.common import Error

router = APIRouter(tags=["evidence"])


@router.post(
    "/evidence/search",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def evidence_search(payload: Query | None = None) -> Evidence:
    """Reserved for Evidence. TODO require input and enable success after validation."""
    raise EnginePending("evidence")
