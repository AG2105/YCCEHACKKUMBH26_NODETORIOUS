from app.schemas.mutation import Mutation


def estimate(row: Mutation) -> float:
    """TODO Require VAF, purity, multiplicity and local copy number."""
    raise NotImplementedError("estimate")
