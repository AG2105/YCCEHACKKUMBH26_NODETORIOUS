import pytest
from pydantic import ValidationError

from app.core.exceptions import ResourceUnavailable
from app.schemas.analysis import Stage
from app.schemas.pathway import PathwayResult
from app.services.analysis_pipeline import collect


def test_partial_failure():
    result = PathwayResult(gene_scores={"a": 1}, pathway_scores={}, unmapped_genes=[])

    def missing():
        raise ResourceUnavailable("private path")

    output = collect({
        "signatures": missing,
        "pathways": lambda: Stage(status="completed", result=result, warnings=[]),
    })
    assert output.stages["signatures"].result is None
    assert output.stages["pathways"].result == result
    assert "private" not in output.model_dump_json()


def test_stage_guards():
    with pytest.raises(ValidationError):
        Stage(status="completed", warnings=[])
    with pytest.raises(ValidationError):
        Stage(status="failed", warnings=["missing"], result=PathwayResult(
            gene_scores={}, pathway_scores={}, unmapped_genes=[]
        ))
