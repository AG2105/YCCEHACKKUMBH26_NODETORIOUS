"""Conditional density-dependent growth and explicit clone-state transitions."""
from typing import Any

import networkx as nx
import numpy as np
from scipy.integrate import solve_ivp

from app.core.exceptions import InputTypeError


def configuration(config: dict[str, Any], ids: list[str]) -> tuple[np.ndarray, float | None]:
    transitions = config.get("transitionRatesPerDay", {})
    if not isinstance(transitions, dict):
        raise InputTypeError("Transition rates must be an object")
    matrix = np.zeros((len(ids), len(ids)))
    graph = nx.DiGraph()
    graph.add_nodes_from(ids)
    for source, targets in transitions.items():
        if source not in ids or not isinstance(targets, dict):
            raise ValueError("Unknown transition source")
        for target, rate in targets.items():
            if (target not in ids or target == source or isinstance(rate, bool)
                    or not isinstance(rate, (int, float)) or not np.isfinite(rate)
                    or not 0 <= rate <= 10):
                raise ValueError("Invalid transition")
            graph.add_edge(source, target)
            matrix[ids.index(target), ids.index(source)] = rate
            matrix[ids.index(source), ids.index(source)] -= rate
    if not nx.is_directed_acyclic_graph(graph):
        raise ValueError("Acquired-state transitions must form a directed acyclic graph")
    capacity = config.get("carryingCapacity")
    if capacity is not None and (
        isinstance(capacity, bool) or not isinstance(capacity, (int, float))
        or not np.isfinite(capacity) or capacity <= 0
    ):
        raise ValueError("Carrying capacity must be positive")
    return matrix, capacity


def integrate_phase(
    start: float, end: float, state: np.ndarray, grid: np.ndarray,
    growth: np.ndarray, kill: np.ndarray, matrix: np.ndarray, capacity: float | None,
) -> np.ndarray:
    if capacity is not None and (growth < 0).any():
        raise ValueError("Density-dependent mode requires nonnegative intrinsic growth rates")

    def derivative(time, population):
        density = 1.0 if capacity is None else 1 - population.sum() / capacity
        return (growth * density - kill) * population + matrix @ population

    result = solve_ivp(
        derivative, (start, end), state, t_eval=grid,
        rtol=1e-8, atol=1e-11,
    )
    values = result.y.T
    if (not result.success or not np.isfinite(values).all()
            or (values < -1e-8).any() or (values > 1e200).any()):
        raise ValueError("Numerically unsupported coupled trajectory")
    # Remove solver round-off only. Substantive negatives are rejected above.
    return np.maximum(values, 0)
