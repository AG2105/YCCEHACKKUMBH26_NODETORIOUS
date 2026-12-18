from pathlib import Path

from app.schemas.common import Build
from app.schemas.mutation import Mutation


def parse_vcf(path: Path, build: Build) -> list[Mutation]:
    """TODO Parse VCF via pysam, splitting multiallelic rows into inclusive intervals."""
    raise NotImplementedError("parse_vcf")
