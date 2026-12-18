import numpy as np
from scipy.optimize import nnls

from .sbs96 import LABELS


def cosine(x, y):
    scale = np.linalg.norm(x) * np.linalg.norm(y)
    return float(np.clip(x @ y / scale, 0, 1)) if scale else None


ACTIVE = 0.05


def _select(matrix, y):
    """Forward multinomial selection with a complexity penalty and EM refits."""
    total = y.sum()
    weights = np.zeros(matrix.shape[1])
    if not total:
        return weights, 0.
    basis = matrix[y > 0].T.copy()
    counts = y[y > 0]
    active = []
    current = np.zeros_like(counts)
    score = -np.inf
    for _ in range(matrix.shape[1]):
        grid = np.array([1.]) if not active else np.array([.01, .03, .07, .15, .3, .5, .75])
        mixtures = current + grid[:, None, None] * (basis - current)
        likelihood = np.log(np.maximum(mixtures, 1e-15)) @ counts
        likelihood[:, active] = -np.inf
        row, index = np.unravel_index(likelihood.argmax(), likelihood.shape)
        if likelihood[row, index] <= score:
            break
        trial = active + [index]
        profiles = basis[trial]
        w = np.append(weights[active] * (1 - grid[row]), grid[row])
        for _ in range(100):
            updated = w * (profiles @ (counts / np.maximum(w @ profiles, 1e-15)))
            if not updated.sum():
                return weights * total, np.linalg.norm(matrix @ weights * total - y)
            updated /= updated.sum()
            delta = np.max(abs(updated - w))
            w = updated
            if delta < 1e-7:
                break
        candidate = w @ profiles
        value = counts @ np.log(np.maximum(candidate, 1e-15))
        if value - score <= .5 * np.log(max(total, 2)):
            break
        active, current, score = trial, candidate, value
        weights[active] = w
    weights *= total
    return weights, np.linalg.norm(matrix @ weights - y)


def exposure_bootstrap_fields(y, ids, refit, fitting_method):
    """Add conditional percentile intervals without discarding a valid nominal fit."""
    draws, seed = 200, 42
    total = int(y.sum())
    samples = np.zeros((draws, len(ids)))
    if total:
        try:
            for i, counts in enumerate(np.random.default_rng(seed).multinomial(total, y / total, size=draws)):
                weights = refit(counts.astype(float))
                mass = weights.sum()
                if not np.isfinite(mass) or (weights < 0).any():
                    raise RuntimeError("Invalid fitted exposures")
                if mass:
                    samples[i] = weights / mass
        except (RuntimeError, np.linalg.LinAlgError):
            return {"exposureUncertaintyWarning": "A bootstrap refit failed. Exposure intervals and stability are unavailable."}
    lower, upper = np.quantile(samples, [.025, .975], axis=0)
    stability = (samples > 0).mean(axis=0)
    return {"exposureUncertainty": {
        "method": "Multinomial bootstrap percentile",
        "fittingMethod": fitting_method,
        "resamples": draws,
        "seed": seed,
        "confidenceLevel": .95,
        "stabilityDefinition": "Fraction of resamples with positive fitted exposure",
        "signatures": {
            name: {"lower": float(lo), "upper": float(hi), "stability": float(rate)}
            for name, lo, hi, rate in zip(ids, lower, upper, stability, strict=True)
        },
    }}


def fit(counts, reference, *, sparse=False, select=False, bootstrap=False):
    if sparse and select:
        raise ValueError("Choose one fitting method")
    ids, matrix, metadata = reference
    if set(counts) != set(LABELS):
        raise ValueError("expected named SBS96 counts")
    y = np.array([counts[k] for k in LABELS], dtype=float)
    if not np.isfinite(y).all() or (y < 0).any() or (y != np.floor(y)).any():
        raise ValueError("expected nonnegative integer counts")
    def refit(values):
        weights, error = _select(matrix, values) if select else nnls(matrix, values)
        if sparse and weights.sum():
            keep = weights / weights.sum() >= ACTIVE
            keep[weights.argmax()] = True
            reduced, error = nnls(matrix[:, keep], values)
            weights[:] = 0
            weights[keep] = reduced
        return weights, error

    weights, error = refit(y)
    predicted = matrix @ weights
    exposures = weights / weights.sum() if weights.sum() else weights
    warnings = []
    if not y.sum():
        warnings.append("No accepted SNVs. Exposures undefined and reported as zeros.")
    elif not weights.sum():
        warnings.append("No signature support for observed spectrum.")
    elif y.sum() <= 100:
        warnings.append("100 or fewer SNVs. Exposures may be unstable.")
    result = dict(**metadata, modelVersion="0.2.0+forward" if select else ("0.1.0+sparse05" if sparse else "0.1.0"), mutationCount=int(y.sum()),
                sbs96=dict(zip(LABELS, y.astype(int).tolist())),
                signatures=[{"signatureId": s, "attributedMutationCount": float(w), "exposure": float(e)}
                            for s, w, e in zip(ids, weights, exposures)],
                reconstruction={"cosineSimilarity": cosine(y, predicted), "error": float(error),
                                    "sbs96": dict(zip(LABELS, predicted.tolist()))},
                qualityWarnings=warnings)
    if bootstrap and y.sum() and weights.sum():
        method = "Forward multinomial selection with EM" if select else (
            "Non-negative least squares (NNLS), sparse 5% refit" if sparse else "Non-negative least squares (NNLS)"
        )
        result.update(exposure_bootstrap_fields(y, ids, lambda values: refit(values)[0], method))
    return result
