from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Fraction = Annotated[float, Field(ge=0, le=1)]
Build = Literal["GRCh37", "GRCh38"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Error(Contract):
    detail: str


class Health(Contract):
    status: Literal["ok"]
    version: str


class Status(Contract):
    engines: dict[str, bool]
    references: dict[str, bool]
    checkpoints: list[str]
    genome_build: Build
