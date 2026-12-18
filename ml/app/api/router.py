from fastapi import APIRouter

from app.api.routes import (
    analysis,
    clones,
    evidence,
    health,
    pathways,
    predictions,
    signatures,
    simulation,
)

router = APIRouter(prefix="/api/v1")
for module in (health, analysis, clones, evidence, pathways, predictions,
               signatures, simulation):
    router.include_router(module.router)
