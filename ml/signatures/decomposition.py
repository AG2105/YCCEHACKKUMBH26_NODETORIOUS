import numpy as np
from scipy.optimize import nnls

from .sbs96 import LABELS


def cosine(x, y):
    scale = np.linalg.norm(x) * np.linalg.norm(y)
    return float(np.clip(x @ y / scale, 0, 1)) if scale else None


ACTIVE = 0.05


def fit(counts, reference, *, sparse=False):
    ids, matrix, metadata = reference
    if set(counts) != set(LABELS):
        raise ValueError("expected named SBS96 counts")
    y = np.array([counts[k] for k in LABELS], dtype=float)
    if not np.isfinite(y).all() or (y < 0).any() or (y != np.floor(y)).any():
        raise ValueError("expected nonnegative integer counts")
    weights, error = nnls(matrix, y)
    if sparse and weights.sum():
        keep = weights / weights.sum() >= ACTIVE
        keep[weights.argmax()] = True
        reduced, error = nnls(matrix[:, keep], y)
        weights[:] = 0
        weights[keep] = reduced
    predicted = matrix @ weights
    exposures = weights / weights.sum() if weights.sum() else weights
    warnings = []
    if not y.sum():
        warnings.append("No accepted SNVs. Exposures undefined and reported as zeros.")
    elif not weights.sum():
        warnings.append("No signature support for observed spectrum.")
    elif y.sum() <= 100:
        warnings.append("100 or fewer SNVs. Exposures may be unstable.")
    return dict(**metadata, modelVersion="0.1.0+sparse05" if sparse else "0.1.0", mutationCount=int(y.sum()),
                sbs96=dict(zip(LABELS, y.astype(int).tolist())),
                signatures=[{"signatureId": s, "attributedMutationCount": float(w), "exposure": float(e)}
                            for s, w, e in zip(ids, weights, exposures)],
                reconstruction={"cosineSimilarity": cosine(y, predicted), "error": float(error),
                                    "sbs96": dict(zip(LABELS, predicted.tolist()))},
                qualityWarnings=warnings)
