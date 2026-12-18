from app.schemas.evidence import Evidence
from app.schemas.simulation import SupportedParameter


def resolve(evidence: Evidence, clone_id: str, agent: str) -> SupportedParameter:
    """TODO Require traceable experimental rates or report insufficient support."""
    raise NotImplementedError("resolve")
