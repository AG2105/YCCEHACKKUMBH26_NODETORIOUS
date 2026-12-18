import numpy as np
from sklearn.model_selection import GroupShuffleSplit

from app.core.config import settings


def split_groups(groups: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """Partition by patient or cell line before fitting any transformations."""
    if any(not group.strip() or group != group.strip() for group in groups):
        raise ValueError("Expected canonical group IDs")
    splitter = GroupShuffleSplit(
        n_splits=1, test_size=0.2, random_state=settings.random_seed
    )
    return next(splitter.split(groups, groups=groups))
