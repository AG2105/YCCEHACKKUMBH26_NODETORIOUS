from pathlib import Path

from app.schemas.evidence import Evidence, Query


def search(query: Query, snapshot: Path) -> Evidence:
    """TODO Retrieve disease-matched reactome records and flag evidence gaps."""
    raise NotImplementedError("search")
