from typing import Literal, Self

from pydantic import model_validator

from app.schemas.clone import CloneTree
from app.schemas.common import Contract
from app.schemas.evidence import Evidence
from app.schemas.pathway import PathwayResult
from app.schemas.prediction import Prediction
from app.schemas.signature import SignatureResult
from app.schemas.simulation import Simulation


class Stage(Contract):
    status: Literal["completed", "failed", "skipped", "unavailable"]
    warnings: list[str]
    result: (SignatureResult | PathwayResult | Prediction | CloneTree
             | Simulation | Evidence | None) = None

    @model_validator(mode="after")
    def check_result(self) -> Self:
        if (self.status == "completed") != (self.result is not None):
            raise ValueError("Only completed stages must contain a result")
        return self


class Analysis(Contract):
    stages: dict[str, Stage]
