from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.mutation import MutationBatch
from app.schemas.clone import CloneTree
from app.schemas.common import Error

router = APIRouter(tags=["clones"])


@router.post(
    "/clones/reconstruct",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def clones_reconstruct(payload: MutationBatch | None = None) -> CloneTree:
    """Reserved for CloneTree. TODO require input and enable success after validation."""
    raise EnginePending("clones")
