from fastapi import APIRouter

from app.core.exceptions import EnginePending
from app.schemas.common import Error
from app.schemas.simulation import Scenario, Simulation

router = APIRouter(tags=["simulation"])


@router.post(
    "/simulation/resistance",
    status_code=501,
    response_model=Error,
    responses={422: {"model": Error}, 503: {"model": Error}},
)
def simulation_resistance(payload: Scenario | None = None) -> Simulation:
    """Reserved for Simulation. TODO require input and enable success after validation."""
    raise EnginePending("simulation")
