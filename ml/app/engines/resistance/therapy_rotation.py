import math

from app.engines.resistance.population_model import integrate
from app.schemas.simulation import Scenario, Simulation


def compare(scenario: Scenario) -> Simulation:
    """Compare equal-horizon schedules without making a treatment recommendation."""
    horizons = [sum(phase.days for phase in phases)
                for phases in scenario.schedules.values()]
    if not all(math.isclose(horizon, horizons[0]) for horizon in horizons):
        raise ValueError("Schedules must have equal comparison horizons")
    return Simulation(
        trajectories={name: integrate(scenario, name) for name in scenario.schedules},
        assumptions=[
            "Initial fractions denote exclusive populations",
            "Piecewise constant net growth; no interactions or mutation acquisition",
            "Parameters supplied by caller; no inferred drug sensitivity",
            "Normalized fractions omit total burden",
        ],
    )
