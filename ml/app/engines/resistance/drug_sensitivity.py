from typing import Any

from app.core.exceptions import ResourceUnavailable
from app.engines.resistance.assays import summarize
from app.schemas.evidence import Evidence
from app.schemas.simulation import SupportedParameter


def resolve(
    evidence: Evidence, clone_id: str, agent: str, *, assay: dict[str, Any] | None = None,
) -> SupportedParameter:
    """Return an assay net-rate difference relative to untreated control per day.

    Molecular/disease matching is performed by the canonical forecast service.
    Citations alone never determine quantitative rates.
    """
    if assay is None or evidence.status != "available":
        raise ResourceUnavailable("Quantitative assay and evidence required")
    if assay.get("cloneId") != clone_id or assay.get("drugId") != agent:
        raise ValueError("Assay clone and agent differ")
    ids = assay.get("evidenceIds", [])
    citations = [entry for entry in evidence.citations if entry.source_id in ids]
    if not citations:
        raise ResourceUnavailable("Assay citation does not resolve")
    return SupportedParameter(
        clone_id=clone_id, agent=agent,
        rate_per_day=-summarize(assay)["netKillRatePerDay"],
        provenance="experimental", citation=citations[0],
    )
