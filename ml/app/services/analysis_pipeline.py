from collections.abc import Callable

from app.core.exceptions import EnginePending, ResourceUnavailable
from app.schemas.analysis import Analysis, Stage
from app.schemas.mutation import MutationBatch


def collect(steps: dict[str, Callable[[], Stage]]) -> Analysis:
    """Keep independent results and sanitize failures before returning to Node."""
    stages = {}
    for name, step in steps.items():
        try:
            stages[name] = step()
        except ResourceUnavailable:
            stages[name] = Stage(status="unavailable", warnings=["Missing resource"])
        except EnginePending:
            stages[name] = Stage(status="skipped", warnings=["Not implemented"])
        except (ValueError, RuntimeError, ArithmeticError):
            stages[name] = Stage(status="failed", warnings=["Computation failed"])
    return Analysis(stages=stages)


def analyze(batch: MutationBatch) -> Analysis:
    """TODO wire validated stages and skip dependents on prerequisite failure."""
    raise EnginePending("analysis")
