from app.schemas.mutation import Mutation
from app.schemas.pathway import PathwayResult


def seed_scores(rows: list[Mutation]) -> dict[str, float]:
    """TODO Define mutation weights and report annotation gaps."""
    raise NotImplementedError("seed_scores")


def aggregate(
    scores: dict[str, float], mapping: dict[str, set[str]]
) -> PathwayResult:
    """TODO Aggregate propagated gene scores with pathway size controls."""
    raise NotImplementedError("aggregate")
