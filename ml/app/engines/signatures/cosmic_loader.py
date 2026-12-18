from pathlib import Path

import pandas as pd

from app.schemas.common import Build


def load(path: Path, build: Build, release: str) -> pd.DataFrame:
    """TODO Validate COSMIC channel order, build and column normalization."""
    raise NotImplementedError("load")
