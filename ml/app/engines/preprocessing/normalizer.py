from pathlib import Path

from app.schemas.mutation import Mutation


def normalize(row: Mutation, genome: Path) -> Mutation:
    """TODO Check REF and left-align against the matched FASTA."""
    raise NotImplementedError("normalize")
