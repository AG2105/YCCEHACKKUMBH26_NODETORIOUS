"""Conditional assignment stability from read-count perturbations."""
import numpy as np


def support(
    labels: list[int], fractions: list[float],
    measurements: list[tuple[int, int, float] | None], seed: int,
) -> dict[int, float | None]:
    if len(labels) != len(fractions) or len(labels) != len(measurements):
        raise ValueError("Assignment inputs must align")
    groups = sorted(set(labels))
    centers = np.array([np.mean([fraction for label, fraction in zip(
        labels, fractions, strict=True) if label == group]) for group in groups])
    rng = np.random.default_rng(seed)
    scores = {group: [] for group in groups}
    missing = set()
    for label, measurement in zip(labels, measurements, strict=True):
        if measurement is None:
            missing.add(label)
            continue
        count, depth, scale = measurement
        draws = rng.beta(count + .5, depth-count + .5, size=512) * scale
        nearest = np.argmin(np.abs(draws[:, None]-centers), axis=1)
        scores[label].append(float(np.mean(nearest == groups.index(label))))
    return {
        group: float(np.mean(scores[group])) if scores[group] and group not in missing else None
        for group in groups
    }
