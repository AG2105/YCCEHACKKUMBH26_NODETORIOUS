from typing import Literal

from app.schemas.common import Contract, Fraction, Identifier


class Clone(Contract):
    clone_id: Identifier
    parent_id: Identifier | None
    role: Literal["trunk", "branch", "ambiguous"]
    fraction: Fraction
    mutation_indices: list[int]
    confidence: Fraction | None


class CloneTree(Contract):
    clones: list[Clone]
    ambiguities: list[str]
