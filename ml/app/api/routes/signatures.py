from typing import Annotated

from fastapi import APIRouter, Body

from app.services.signature_adapter import analyze

router = APIRouter(tags=["signatures"])


@router.post("/signatures/analyze")
def signatures_analyze(payload: Annotated[dict, Body()]) -> dict:
    return analyze(payload)
