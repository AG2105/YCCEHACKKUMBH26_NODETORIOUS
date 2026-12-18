"""Conditional read-count uncertainty under a fixed purity/CN/multiplicity model."""
import numpy as np
from scipy.special import betainc, betaincinv
from scipy.stats import beta


def ccf_interval(
    alternate_count: int, depth: int, scale: float, level: float = .95,
) -> tuple[float, float]:
    """Jeffreys binomial interval, scaled to CCF without silently clipping at one.

    Values above one expose incompatibility or measurement uncertainty.
    Does not include uncertainty in purity, copy number or multiplicity.
    """
    if (isinstance(depth, bool) or isinstance(alternate_count, bool)
            or not isinstance(depth, int) or not isinstance(alternate_count, int)
            or depth <= 0 or not 0 <= alternate_count <= depth
            or not np.isfinite(scale) or scale <= 0 or not 0 < level < 1):
        raise ValueError("Invalid read counts, CCF scale or interval level")
    quantiles = beta.ppf(
        [(1-level)/2, (1+level)/2],
        alternate_count + .5, depth - alternate_count + .5,
    )
    return tuple(float(value * scale) for value in quantiles)


def physical_ccf_draws(alternate_count, depth, scale, rng, size):
    """Draw the Jeffreys VAF distribution conditional on a physical CCF."""
    a, b = alternate_count + .5, depth - alternate_count + .5
    mass = betainc(a, b, min(1.0, 1.0 / scale))
    return betaincinv(a, b, rng.random(size) * mass) * scale
