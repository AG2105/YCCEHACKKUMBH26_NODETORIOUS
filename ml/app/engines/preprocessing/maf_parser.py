from pathlib import Path

from app.schemas.common import Build
from app.schemas.mutation import Mutation


def parse_maf(path: Path, build: Build) -> list[Mutation]:
    """TODO Parse tabular MAF with explicit column mapping into inclusive intervals."""
    raise NotImplementedError("parse_maf")
