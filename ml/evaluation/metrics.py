import numpy as np
from scipy.spatial.distance import cosine
from sklearn.metrics import roc_auc_score


def exposure_cosine(expected: np.ndarray, actual: np.ndarray) -> float:
    """Compare aligned nonnegative exposure vectors."""
    for vector in (expected, actual):
        if (vector.ndim != 1 or not np.isfinite(vector).all()
                or np.any(vector < 0) or not vector.any()):
            raise ValueError("Invalid exposure vector")
    if expected.shape != actual.shape:
        raise ValueError("Misaligned exposures")
    return float(1 - cosine(expected, actual))


def binary_auroc(labels: np.ndarray, scores: np.ndarray) -> float:
    if np.unique(labels).size != 2:
        raise ValueError("Expected two classes")
    return float(roc_auc_score(labels, scores))


def concordance(times: np.ndarray, events: np.ndarray, risk: np.ndarray) -> float:
    """TODO specify comparable pairs, censoring and ties for survival tasks."""
    raise NotImplementedError("C-index")
