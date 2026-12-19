from pathlib import Path

import pytest

from app.engines.resistance.assays import relative_population_summary
from evaluation.validate_public_data import run

ROOT = Path(__file__).resolve().parents[1]


def test_duration_free_measurements_do_not_invent_rates():
    result = relative_population_summary([2, 4, 8], [1, 2, 4])
    assert result["ratio"] == pytest.approx(.5)
    assert result["lower"] == pytest.approx(.5)
    assert "netKillRatePerDay" not in result


def test_public_validation_rejects_unpinned_bytes(tmp_path):
    (tmp_path / "heiser_taxol.tsv").write_text("untrusted")
    with pytest.raises(ValueError):
        run(tmp_path)


@pytest.mark.skipif(
    not (ROOT / "data/validation/clonal/aml_clusters.tsv").exists(),
    reason="Explicit pinned public-data download required",
)
def test_independent_public_dataset_audit():
    result = run(ROOT / "data/validation/clonal")
    assert result["synthetic"] is False
    assert result["clonality"]["sourceRows"] == 815
    assert result["clonality"]["includedRows"] == 804
    assert result["clonality"]["ccfInferenceValidated"] is False
    assert result["drugResponse"]["cellLines"] == 48
    assert result["drugResponse"]["doseCellLineGroups"] == 432
    assert result["drugResponse"]["allRatiosIndependentlyChecked"] is True
    assert result["simulation"]["heldOutGroups"] == 351
    assert result["simulation"]["excludedGroups"] == 81
    assert result["simulation"]["calendarTimeValidated"] is False
    assert result["simulation"]["meanAbsoluteRatioError"] == pytest.approx(.0870732377791234)


def test_holdout_does_not_leak_duplicate_replicates():
    from evaluation.validate_public_data import replicate_check

    group = dict(biologicalReplicates=["a", "z", "z"], treatedPopulations=[1, 2, 8],
                 controlPopulations=[2, 2, 2])
    # Training ratio 0.5, held-out geometric mean 2.
    assert replicate_check([group])["meanAbsoluteRatioError"] == pytest.approx(1.5)
    group["biologicalReplicates"] = ["a"] * 3
    assert replicate_check([group])["meanAbsoluteRatioError"] is None
