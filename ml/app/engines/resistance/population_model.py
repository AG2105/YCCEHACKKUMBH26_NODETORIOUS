"""Piecewise constant, clone-specific net growth using SciPy ODE integration."""
import math

import numpy as np
from scipy.integrate import solve_ivp

from app.schemas.simulation import Scenario, TimePoint


def integrate(scenario: Scenario, schedule: str) -> list[TimePoint]:
    """Simulate exclusive populations. Parameters are net rates per day.

    Fractions alone omit burden, so use integrate_populations for analysis.
    No rates or drug effects are inferred from clone genotype.
    """
    days, populations = integrate_populations(scenario, schedule)
    ids = [clone.clone_id for clone in scenario.clones]
    return [
        TimePoint(day=float(day), fractions=dict(zip(
            ids, (row / row.sum()).tolist(), strict=True
        )))
        for day, row in zip(days, populations, strict=True)
    ]


def integrate_populations(
    scenario: Scenario, schedule: str,
) -> tuple[np.ndarray, np.ndarray]:
    """Return daily samples and all phase boundaries in relative-burden units."""
    ids = [clone.clone_id for clone in scenario.clones]
    if len(set(ids)) != len(ids) or schedule not in scenario.schedules:
        raise ValueError("Duplicate clone IDs or unknown schedule")
    if any(clone.parent_id is not None for clone in scenario.clones):
        raise ValueError("Supply disjoint populations, not overlapping tree prevalences")
    state = np.array([clone.fraction for clone in scenario.clones], dtype=float)
    if not 0 < state.sum() <= 1 + 1e-6:
        raise ValueError("Exclusive initial fractions must have positive mass <=1")
    parameters = {}
    for parameter in scenario.parameters:
        key = parameter.clone_id, parameter.agent
        if key in parameters or parameter.clone_id not in ids:
            raise ValueError("Duplicate or unknown clone parameter")
        if not math.isfinite(parameter.rate_per_day) or abs(parameter.rate_per_day) > 10:
            raise ValueError("Rate outside supported numerical range [-10,10]/day")
        parameters[key] = parameter.rate_per_day
    phases = scenario.schedules[schedule]
    horizon = sum(phase.days for phase in phases)
    if not phases or horizon > 3650:
        raise ValueError("Require schedule duration in (0,3650] days")
    times, rows = [0.0], [state.copy()]
    start = 0.0
    for phase in phases:
        end = start + phase.days
        if any((clone_id, phase.agent) not in parameters for clone_id in ids):
            raise ValueError("Every clone requires an explicit rate for every phase")
        rates = np.array([parameters[clone_id, phase.agent] for clone_id in ids])
        # Integrate log populations to preserve nonnegativity across wide scales.
        positive = state > 0
        log_state = np.log(state[positive])
        sample_times = np.unique(np.r_[np.arange(math.floor(start) + 1, end), end])
        derivative = rates[positive].copy()
        solution = solve_ivp(
            lambda t, y, derivative=derivative: derivative, (start, end), log_state,
            t_eval=sample_times, rtol=1e-8, atol=1e-10,
        )
        if not solution.success or np.max(solution.y, initial=-np.inf) > 600:
            raise ValueError("Numerically unsupported trajectory")
        phase_rows = np.zeros((len(sample_times), len(ids)))
        phase_rows[:, positive] = np.exp(solution.y.T)
        if not np.isfinite(phase_rows).all() or (phase_rows.sum(axis=1) == 0).any():
            raise ValueError("Trajectory underflow or nonfinite population")
        times.extend(sample_times.tolist())
        rows.extend(phase_rows)
        state, start = phase_rows[-1], end
    return np.asarray(times), np.asarray(rows)
