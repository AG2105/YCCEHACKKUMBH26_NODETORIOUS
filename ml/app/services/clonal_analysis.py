"""Adapters producing canonical dictionaries without duplicating JSON Schemas."""
from copy import deepcopy
from typing import Any

import numpy as np

from app.core.config import settings
from app.core.exceptions import InputTypeError, ResourceUnavailable
from app.engines.clonal.ccf import estimate
from app.engines.clonal.clustering import cluster
from app.engines.clonal.membership import support
from app.engines.clonal.phylogeny import annotate
from app.engines.clonal.tree_builder import reconstruct
from app.engines.clonal.uncertainty import ccf_interval
from app.engines.resistance.assays import forecast
from app.schemas.mutation import Mutation
from app.services.clonal_config import clonality_config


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
    multiplicities = config.get("mutationMultiplicities", {})
    purity = sample["tumourPurity"]
    if purity is None or not isinstance(multiplicities, dict):
        raise ResourceUnavailable("Purity and mutation multiplicities required")
    rows = profile["mutations"]
    fractions = []
    intervals = []
    measurements = []
    for item in rows:
        if item["filters"] and item["filters"] != ["PASS"]:
            raise ValueError("Filtered mutations must be resolved before inference")
        cn = item["totalCopyNumber"]
        if cn is None:
            matches = [
                segment for segment in profile["copyNumberSegments"]
                if segment["sampleId"] == item["sampleId"]
                and segment["chromosome"] == item["chromosome"]
                and segment["genomeBuild"] == item["genomeBuild"]
                and segment["startPosition"] <= item["position"]
                and segment["endPosition"] >= item["endPosition"]
            ]
            if len(matches) != 1:
                raise ResourceUnavailable("Need one unambiguous covering copy-number segment")
            cn = matches[0]["totalCopyNumber"]
        mult = multiplicities.get(item["mutationId"])
        if mult is None or cn is None or item["vaf"] is None:
            raise ResourceUnavailable("VAF, copy number and multiplicity required")
        if isinstance(mult, bool) or not isinstance(mult, (int, float)):
            raise InputTypeError("Mutation multiplicity must be numeric")
        row = Mutation(
            sample_id=item["sampleId"], chromosome=item["chromosome"],
            position=item["position"], end_position=item["endPosition"],
            reference_allele=item["referenceAllele"], alternate_allele=item["alternateAllele"],
            genome_build=item["genomeBuild"], variant_allele_frequency=item["vaf"],
            tumor_purity=purity, total_copy_number=cn, mutation_multiplicity=mult,
        )
        fractions.append(estimate(row))
        depth, alternate = item["totalReadDepth"], item["alternateReadCount"]
        if depth is not None and alternate is not None and depth > 0:
            if abs(alternate / depth - item["vaf"]) > .5 / depth + 1e-6:
                raise ValueError("Reported VAF conflicts with allele counts")
            scale = (purity * cn + (1-purity) * 2) / (purity * mult)
            intervals.append(ccf_interval(alternate, depth, scale))
            measurements.append((alternate, depth, scale))
        else:
            measurements.append(None)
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
        if request["clonalResult"] != expected:
            raise ValueError("Joint result differs from reproducible inference")
        return expected
    result = deepcopy(request["clonalResult"])
    if result["analysisId"] != request["analysisId"]:
        raise ValueError("Analysis IDs differ")
    mutations = {item["mutationId"] for item in request["profile"]["mutations"]}
    clones = {clone["cloneId"]: clone for clone in result["clones"]}
    assigned = [mid for clone in clones.values() for mid in clone["mutationIds"]]
    if len(set(assigned)) != len(assigned) or not set(assigned) <= mutations:
        raise ValueError("Mutation assignment is duplicate or unknown")
    for clone in clones.values():
        parent = clones.get(clone["parentCloneId"])
        if parent is not None:
            ccf, parent_ccf = clone["cellularPrevalence"], parent["cellularPrevalence"]
            if ccf is not None and parent_ccf is not None and ccf > parent_ccf:
                raise ValueError("Child prevalence exceeds parent")
    result = annotate(result)
    result["assumptions"] = [
        value for value in result["assumptions"]
        if value != "No ancestry or exclusive population fractions inferred from one sample"
    ]
    result["assumptions"].append(
        "Parents and exclusive fractions are conditional on the feasible-tree model; "
        "single-sample biological ancestry is not established"
    )
    result["warnings"].append({
        "code": "ANCESTRY_UNRESOLVED",
        "message": "Biological ancestry remains uncertain; topology is conditional on supplied prevalences and infinite-sites assumptions",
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
