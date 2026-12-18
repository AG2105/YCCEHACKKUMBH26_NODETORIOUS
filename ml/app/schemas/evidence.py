from typing import Literal

from app.schemas.common import Contract, Identifier


class Query(Contract):
    gene: Identifier
    disease: Identifier
    variant: Identifier | None = None


class Citation(Contract):
    source: Literal["CIViC", "COSMIC", "Reactome"]
    source_id: Identifier
    reference: Identifier
    level: Identifier | None
    disease: Identifier


class Evidence(Contract):
    status: Literal["available", "unavailable", "insufficient"]
    citations: list[Citation]
