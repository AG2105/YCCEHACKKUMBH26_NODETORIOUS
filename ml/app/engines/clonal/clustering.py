"""Deterministic exploratory clustering, with component count selected by BIC."""
import numpy as np
from sklearn.mixture import GaussianMixture


def cluster(fractions: list[float], seed: int, max_components: int = 5) -> list[int]:
    """Return labels ordered by descending mean CCF, never calibrated confidence."""
    values = np.asarray(fractions, dtype=float)
    if values.ndim != 1 or not len(values) or not np.isfinite(values).all():
        raise ValueError("Expected finite CCF vector")
    if (values < 0).any() or (values > 1).any() or max_components < 1:
        raise ValueError("Invalid CCF or component bound")
    if len(values) < 4 or np.ptp(values) < 1e-8:
        return [0] * len(values)
    x = values[:, None]
    limit = min(max_components, len(np.unique(values)), len(values) // 3)
    models = [
        GaussianMixture(n_components=k, random_state=seed, n_init=5,
                        reg_covar=1e-5).fit(x)
        for k in range(1, limit + 1)
    ]
    converged = [model for model in models if model.converged_]
    if not converged:
        raise RuntimeError("No converged mixture")
    model = min(converged, key=lambda candidate: candidate.bic(x))
    order = np.argsort(-model.means_.ravel())
    ranks = {int(label): rank for rank, label in enumerate(order)}
    return [ranks[int(label)] for label in model.predict(x)]
