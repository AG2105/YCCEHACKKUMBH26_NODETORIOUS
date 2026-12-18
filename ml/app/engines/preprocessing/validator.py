from app.schemas.mutation import Mutation


def validate(rows: list[Mutation]) -> list[str]:
    """TODO Report duplicate variants and missing analysis-specific inputs."""
    raise NotImplementedError("validate")
