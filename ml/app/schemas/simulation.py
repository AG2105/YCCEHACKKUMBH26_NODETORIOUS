from typing import Literal

from pydantic import Field, PositiveFloat

from app.schemas.clone import Clone
from app.schemas.common import Contract, Fraction, Identifier
from app.schemas.evidence import Citation


class Rate(Contract):
    clone_id: Identifier
    agent: Identifier
    rate_per_day: float


class Parameter(Rate):
    provenance: Literal["simulated"]
    citation: Citation | None = None


class SupportedParameter(Rate):
    provenance: Literal["experimental"]
    citation: Citation


class Phase(Contract):
    agent: Identifier
    days: PositiveFloat


class Scenario(Contract):
    clones: list[Clone] = Field(min_length=1)
    schedules: dict[Identifier, list[Phase]] = Field(min_length=1)
    parameters: list[SupportedParameter | Parameter] = Field(min_length=1)


class TimePoint(Contract):
    day: float
    fractions: dict[str, Fraction]


class Simulation(Contract):
    trajectories: dict[str, list[TimePoint]]
    assumptions: list[str]
