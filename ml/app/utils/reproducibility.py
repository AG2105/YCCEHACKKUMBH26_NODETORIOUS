import random

import numpy as np

from app.core.config import settings


def seed_all(seed: int | None = None) -> int:
    """Return the integer to pass explicitly as scikit-learn random_state."""
    value = settings.random_seed if seed is None else seed
    random.seed(value)
    np.random.seed(value)
    return value
