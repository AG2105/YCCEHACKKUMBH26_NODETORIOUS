"""Adapters producing canonical dictionaries without duplicating JSON Schemas."""
from copy import deepcopy
from typing import Any

import numpy as np

from app.core.config import settings
from app.core.exceptions import InputTypeError, ResourceUnavailable
from app.engines.clonal.ccf import estimate, local_copy_number
from app.engines.clonal.clustering import cluster
from app.engines.clonal.membership import support
from app.engines.clonal.phylogeny import DRAW_COUNT, annotate
from app.engines.clonal.tree_builder import reconstruct
from app.engines.clonal.uncertainty import ccf_interval, physical_ccf_draws
from app.engines.resistance.assays import forecast
from app.schemas.mutation import Mutation
from app.services.clonal_config import clonality_config


def baseline_measurement(item, sample, config, segments):
    if item["filters"] and item["filters"] != ["PASS"]:
        raise ValueError("Filtered mutations must be resolved before inference")
    if item["sampleId"] != sample["sampleId"] or item["genomeBuild"] != sample["genomeBuild"]:
        raise ValueError("Sample identity/build mismatch")
    purity = sample["tumourPurity"]
    mult = config.get("mutationMultiplicities", {}).get(item["mutationId"])
    if purity is None or mult is None or item["vaf"] is None:
        raise ResourceUnavailable("VAF, purity, copy number and multiplicity required")
    if isinstance(mult, bool) or not isinstance(mult, (int, float)):
        raise InputTypeError("Mutation multiplicity must be numeric")
    cn = local_copy_number(item, segments)
    row = Mutation(
        sample_id=item["sampleId"], chromosome=item["chromosome"],
        position=item["position"], end_position=item["endPosition"],
        reference_allele=item["referenceAllele"], alternate_allele=item["alternateAllele"],
        genome_build=item["genomeBuild"], variant_allele_frequency=item["vaf"],
        tumor_purity=purity, total_copy_number=cn, mutation_multiplicity=mult,
    )
    point = estimate(row)
    depth, alternate = item["totalReadDepth"], item["alternateReadCount"]
    if depth is None or alternate is None or depth == 0:
        return point, None
    if not 0 <= alternate <= depth or abs(alternate / depth - item["vaf"]) > .5 / depth + 1e-6:
        raise ValueError("Reported VAF conflicts with allele counts")
    scale = (purity * cn + (1 - purity) * 2) / (purity * mult)
    return point, (alternate, depth, scale)


def baseline_tree_draws(clones, rows, sample, config, segments, seed):
    """Build conditional clone means only for coherent, completely measured clusters."""
    rng = np.random.default_rng(seed)
    draws = np.full((len(clones), 1, DRAW_COUNT), np.nan)
    for index, clone in enumerate(clones):
        ids = clone["mutationIds"]
        if not ids or clone["cellularPrevalence"] is None:
            continue
        try:
            observations = [baseline_measurement(rows[mid], sample, config, segments)
                            for mid in sorted(ids)]
        except ResourceUnavailable:
            # Legacy requests may supply only cluster prevalences and no measurements.
            continue
        points, measurements = zip(*observations, strict=True)
        if any(item is None for item in measurements) or not np.isclose(
            np.mean(points), clone["cellularPrevalence"], rtol=0, atol=1e-6
        ):
            continue
        draws[index, 0] = sum(
            physical_ccf_draws(*item, rng, DRAW_COUNT) for item in measurements
        ) / len(measurements)
    return draws


def infer(request: dict[str, Any], *, seed: int | None = None) -> dict[str, Any]:
    """Run baseline single-sample or conditional joint inference as requested."""
    profile = request["profile"]
    samples = profile["sampleMetadata"]
    configs = [clonality_config(sample) for sample in samples]
    advanced = (
        len(samples) > 1
        or any(config.get("advanced") or config.get("inferMultiplicity")
               or config.get("copyNumberStates") for config in configs)
        or any(item["chromosome"].removeprefix("chr") in {"X", "Y"}
               for item in profile["mutations"])
    )
    if advanced:
        from app.services.joint_clonality import report
        return report(request, settings.random_seed if seed is None else seed)["result"]
    if len(profile["sampleMetadata"]) != 1 or not profile["mutations"]:
        raise ValueError("Baseline requires one nonempty bulk sample")
    sample = profile["sampleMetadata"][0]
    config = configs[0]
    rows = profile["mutations"]
    observations = [baseline_measurement(item, sample, config, profile["copyNumberSegments"])
                    for item in rows]
    fractions, measurements = map(list, zip(*observations, strict=True))
    intervals = [ccf_interval(*measurement) for measurement in measurements if measurement is not None]
    random_seed = settings.random_seed if seed is None else seed
    labels = cluster(fractions, random_seed)
    tree = reconstruct(labels, fractions)
    stability = support(labels, fractions, measurements, random_seed)
    for clone in tree.clones:
        clone.confidence = stability[labels[clone.mutation_indices[0]]]
    result = {
        "schemaVersion": "1.0.0", "analysisId": request["analysisId"],
        "clones": [{
            "cloneId": clone.clone_id, "cellularPrevalence": clone.fraction,
            "exclusivePopulationFraction": None,
            "mutationIds": [rows[index]["mutationId"] for index in clone.mutation_indices],
            "parentCloneId": None,
            "classification": "TRUNK" if clone.role == "trunk" else "UNRESOLVED",
            "confidence": clone.confidence,
        } for clone in tree.clones],
        "reconstructionConfidence": None, "alternativeTrees": [],
        "assumptions": [
            "Normal autosomal copy number is two; sex chromosomes excluded",
            "Supplied mutation multiplicity and clonal local copy number",
            "Trunk candidate threshold is mean CCF >=0.95",
            "No ancestry or exclusive population fractions inferred from one sample",
            "Clone confidence is conditional read-count assignment stability at fixed GMM centers",
        ],
        "warnings": [{"code": "AMBIGUOUS_PHYLOGENY", "message": text}
                     for text in tree.ambiguities],
    }

    if intervals:
        result["warnings"].append({
            "code": "CONDITIONAL_READ_COUNT_UNCERTAINTY",
            "message": (
                f"95% Jeffreys CCF interval envelope across measured mutations "
                f"[{min(value[0] for value in intervals):.6g}, "
                f"{max(value[1] for value in intervals):.6g}]; "
                "purity, CN and multiplicity fixed; intervals are not clone confidence"
            ),
        })
    if len(intervals) < len(rows):
        result["warnings"].append({
            "code": "READ_DEPTH_UNCERTAINTY_UNAVAILABLE",
            "message": "Some mutations lack paired allele counts for conditional CCF intervals",
        })
    return result


def phylogeny(request: dict[str, Any]) -> dict[str, Any]:
    """Retain supplied edges, verify biological prevalence and report ambiguity."""
    profile = request["profile"]
    samples = profile["sampleMetadata"]
    configs = [clonality_config(sample) for sample in samples]
    advanced = (
        len(samples) > 1
        or any(config.get("advanced") or config.get("inferMultiplicity")
               or config.get("copyNumberStates") for config in configs)
        or any(item["chromosome"].removeprefix("chr") in {"X", "Y"}
               for item in profile["mutations"])
    )
    if advanced:
        from app.services.joint_clonality import report
        expected = report(request, settings.random_seed)["result"]
        def assignments(result):
            return [(clone["cloneId"], clone["mutationIds"], clone["cellularPrevalence"])
                    for clone in result["clones"]]

        supplied = request["clonalResult"]
        # Current results can be verified in full. Historical results predate
        # interval-aware candidates, so verify their unchanged clustering instead.
        same = (supplied == expected if "phylogenyDiagnostics" in supplied
                else assignments(supplied) == assignments(expected))
        if supplied["analysisId"] != request["analysisId"] or not same:
            raise ValueError("Joint result differs from reproducible clustering")
        return expected
    result = deepcopy(request["clonalResult"])
    if result["analysisId"] != request["analysisId"]:
        raise ValueError("Analysis IDs differ")
    mutations = {item["mutationId"]: item for item in profile["mutations"]}
    clones = {clone["cloneId"]: clone for clone in result["clones"]}
    if len(clones) != len(result["clones"]):
        raise ValueError("Duplicate clone IDs")
    assigned = [mid for clone in clones.values() for mid in clone["mutationIds"]]
    if len(set(assigned)) != len(assigned) or not set(assigned) <= mutations.keys():
        raise ValueError("Mutation assignment is duplicate or unknown")
    for clone in clones.values():
        parent = clones.get(clone["parentCloneId"])
        if parent is not None:
            ccf, parent_ccf = clone["cellularPrevalence"], parent["cellularPrevalence"]
            if ccf is not None and parent_ccf is not None and ccf > parent_ccf:
                raise ValueError("Child prevalence exceeds parent")
    child_mass = {}
    for clone in clones.values():
        parent_id = clone["parentCloneId"]
        if parent_id is not None and clone["cellularPrevalence"] is not None:
            child_mass[parent_id] = child_mass.get(parent_id, 0.0) + clone["cellularPrevalence"]
    if any(clones[parent]["cellularPrevalence"] is not None
           and total > clones[parent]["cellularPrevalence"] + 1e-6
           for parent, total in child_mass.items()):
        raise ValueError("Supplied direct-child prevalences exceed parent prevalence")
    if len(samples) != 1:
        raise ValueError("One sample required for baseline phylogeny")
    draws = baseline_tree_draws(
        result["clones"], mutations, samples[0], configs[0], profile["copyNumberSegments"],
        settings.random_seed,
    )
    result = annotate(result, sample_ids=[samples[0]["sampleId"]], draws=draws,
                      method="single-sample-jeffreys")
    result["assumptions"] = [
        value for value in result["assumptions"]
        if value != "No ancestry or exclusive population fractions inferred from one sample"
    ]
    result["assumptions"].append(
        "Tree draws use independent Jeffreys binomial read uncertainty restricted to physical CCF, "
        "with fixed membership, purity, normal and tumour copy number, and multiplicity"
    )
    result["warnings"].append({
        "code": "ANCESTRY_UNRESOLVED",
        "message": "Biological ancestry remains uncertain. Topology support is the fraction of draws satisfying the model constraints.",
    })
    return result


def resistance(request: dict[str, Any]) -> dict[str, Any]:
    """Summarize measured clone-drug assays, retaining unknowns without measurements."""
    return forecast(request)


def finite_payload(value: Any) -> bool:
    """Reject non-JSON floats that the JSON Schema number type can accept."""
    if isinstance(value, dict):
        return all(finite_payload(item) for item in value.values())
    if isinstance(value, list):
        return all(finite_payload(item) for item in value)
    return not isinstance(value, float) or bool(np.isfinite(value))
