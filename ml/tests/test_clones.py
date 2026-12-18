import json
from copy import deepcopy
from pathlib import Path

import numpy as np
import pytest
from sklearn.metrics import adjusted_rand_score

from app.engines.clonal.ccf import estimate
from app.engines.clonal.clustering import cluster
from app.engines.clonal.tree_builder import reconstruct
from app.schemas.mutation import Mutation
from app.services.clonal_analysis import infer, phylogeny
from app.services.contract_validation import validate

FIXTURES = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def profile_request():
    request = json.loads((FIXTURES / "ProfileAnalysisRequest.valid.json").read_text())
    sample = request["profile"]["sampleMetadata"][0]
    sample["tumourPurity"] = 0.8
    sample["metadata"]["clonality"] = {"mutationMultiplicities": {}}
    prototype = request["profile"]["mutations"][0]
    request["profile"]["mutations"] = []
    rng = np.random.default_rng(83)
    truth = np.r_[np.repeat(0.98, 20), np.repeat(0.16, 12)]
    for index, ccf in enumerate(truth):
        item = deepcopy(prototype)
        item["mutationId"] = f"synthetic-{index}"
        item["vaf"] = float((ccf + rng.normal(0, .002)) * .8 / 2)
        request["profile"]["mutations"].append(item)
        sample["metadata"]["clonality"]["mutationMultiplicities"][item["mutationId"]] = 1
    return request


def test_ccf_formula():
    row = Mutation(
        sample_id="synthetic", chromosome="7", position=10, end_position=10,
        reference_allele="C", alternate_allele="A", genome_build="GRCh38",
        variant_allele_frequency=.2, tumor_purity=.8,
        total_copy_number=3, mutation_multiplicity=1,
    )
    assert estimate(row) == pytest.approx(.7)


@pytest.mark.parametrize("change", [
    {"tumor_purity": None}, {"mutation_multiplicity": None},
    {"variant_allele_frequency": .9}, {"chromosome": "X"},
    {"mutation_multiplicity": 5},
])
def test_ccf_rejects_missing_and_impossible(change):
    row = Mutation(
        sample_id="synthetic", chromosome="1", position=1, end_position=1,
        reference_allele="C", alternate_allele="T", genome_build="GRCh38",
        variant_allele_frequency=.2, tumor_purity=.8,
        total_copy_number=2, mutation_multiplicity=1,
    ).model_copy(update=change)
    with pytest.raises(ValueError):
        estimate(row)


def test_ccf_accepts_explicit_sex_chromosome_normal_copy_number():
    row = Mutation(
        sample_id="synthetic", chromosome="X", position=10, end_position=10,
        reference_allele="C", alternate_allele="A", genome_build="GRCh38",
        variant_allele_frequency=.2, tumor_purity=.8,
        total_copy_number=2, mutation_multiplicity=1,
    )
    assert estimate(row, normal_copy_number=1) == pytest.approx(.45)


def test_blinded_low_vaf_branch_and_contract():
    request = profile_request()
    validate("ProfileAnalysisRequest", request)
    result = infer(request)
    validate("ClonalResult", result)
    assert len(result["clones"]) == 2
    predicted = {}
    for label, clone in enumerate(result["clones"]):
        for mid in clone["mutationIds"]:
            predicted[int(mid.rsplit("-", 1)[1])] = label
    assert adjusted_rand_score([0] * 20 + [1] * 12,
                               [predicted[i] for i in range(32)]) == 1
    assert result["clones"][1]["cellularPrevalence"] == pytest.approx(.16, abs=.01)
    assert all(clone["exclusivePopulationFraction"] is None for clone in result["clones"])
    assert all(clone["parentCloneId"] is None for clone in result["clones"])
    assert infer(request) == result


def test_tree_preserves_ambiguity():
    tree = reconstruct([0, 1], [.7, .2])
    assert all(clone.role == "ambiguous" for clone in tree.clones)
    assert all(clone.confidence is None for clone in tree.clones)


@pytest.mark.parametrize("values", [[], [float("nan")], [-.1], [1.1]])
def test_invalid_cluster(values):
    with pytest.raises(ValueError):
        cluster(values, 42)


def test_reject_phylogeny_child_more_prevalent():
    request = json.loads((FIXTURES / "ClonalRequest.valid.json").read_text())
    request["clonalResult"]["clones"][1]["cellularPrevalence"] = 1
    with pytest.raises(ValueError):
        phylogeny(request)
