import pytest
from app.schemas.mutation import Mutation
from pydantic import ValidationError

ROW = {"sample_id": "synthetic", "chromosome": "1", "position": 7, "end_position": 7,
           "genome_build": "GRCh38", "reference_allele": "A", "alternate_allele": "T"}


def test_missing_measurements():
    row = Mutation(**ROW)
    assert row.variant_allele_frequency is None and row.tumor_purity is None
    assert Mutation(**ROW, variant_allele_frequency=0, tumor_purity=1)


@pytest.mark.parametrize("change", [
    {"variant_allele_frequency": -0.1}, {"variant_allele_frequency": 1.01},
    {"tumor_purity": 0}, {"tumor_purity": 1.1}, {"position": 0},
    {"end_position": 6}, {"total_read_depth": 5, "alternate_read_count": 6},
    {"sample_id": " "}, {"genome_build": None},
])
def test_invalid(change):
    with pytest.raises(ValidationError):
        Mutation(**(ROW | change))
