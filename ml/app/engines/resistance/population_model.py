from app.schemas.simulation import Scenario, TimePoint


def integrate(scenario: Scenario, schedule: str) -> list[TimePoint]:
    """TODO Integrate clone ODEs via SciPy solve_ivp on each phase."""
    raise NotImplementedError("integrate")
