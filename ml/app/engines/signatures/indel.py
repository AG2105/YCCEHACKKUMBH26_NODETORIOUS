from pathlib import Path

from app.schemas.mutation import Mutation


def catalogue(rows: list[Mutation], genome: Path) -> dict[str, int]:
    """TODO Count indel channels via SigProfilerMatrixGenerator."""
    raise NotImplementedError("catalogue")
