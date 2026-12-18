"""Conditional joint inference using discrete CCF likelihoods and feasible forests."""
import numpy as np
from scipy.special import logsumexp
from scipy.stats import binom
from sklearn.mixture import GaussianMixture

from app.core.exceptions import MissingJointObservations, ResourceUnavailable
from app.engines.clonal.ccf import local_copy_number
from app.engines.clonal.phylogeny import DRAW_COUNT, annotate, enumerate_forests
from app.services.clonal_config import clonality_config, mapping_setting

GRID = np.linspace(0, 1, 501)


def numeric(value, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not np.isfinite(value) or not low <= value <= high:
        raise ValueError("Invalid biological parameter")
    return float(value)


def observation(item, sample, segments):
    config = clonality_config(sample)
    purity = numeric(sample["tumourPurity"], .000001, 1)
    chrom = item["chromosome"].removeprefix("chr")
    if chrom not in [str(i) for i in range(1, 23)] + ["X", "Y"]:
        raise ValueError("Unsupported chromosome")
    if chrom in ("X", "Y"):
        normal_copy_numbers = mapping_setting(config, "normalCopyNumbers")
        normal_by_mutation = mapping_setting(config, "normalCopyNumbersByMutation")
        normal = normal_by_mutation.get(item["mutationId"], normal_copy_numbers.get(chrom))
        if normal is None:
            raise ResourceUnavailable("Explicit normal X/Y copy number required; PAR loci need locus overrides")
    else:
        normal = 2
    normal = numeric(normal, 0, 4)
    copy_number_states = mapping_setting(config, "copyNumberStates")
    states = copy_number_states.get(item["mutationId"])
    if states is None:
        cn = local_copy_number(item, segments)
        states = [{"fraction": 1, "totalCopyNumber": cn}]
    if (not isinstance(states, list) or not states or len(states) > 16
            or any(not isinstance(state, dict)
                   or "fraction" not in state or "totalCopyNumber" not in state
                   for state in states)):
        raise ValueError("Require bounded copy-number mixture")
    fractions = [numeric(s["fraction"], 0, 1) for s in states]
    numbers = [numeric(s["totalCopyNumber"], 0, 20) for s in states]
    if abs(sum(fractions)-1) > 1e-8:
        raise ValueError("Copy-number fractions must sum to one")
    average = float(np.dot(fractions, numbers))
    given = mapping_setting(config, "mutationMultiplicities").get(item["mutationId"])
    state_multiplicities = [s.get("mutationMultiplicity") for s in states]
    if any(value is not None for value in state_multiplicities):
        if given is not None or any(value is None for value in state_multiplicities):
            raise ValueError("Use either complete state-specific or per-mutation multiplicities")
        copies = [numeric(value, .000001, cn)
                  for value, cn in zip(state_multiplicities, numbers, strict=True)]
        mults = [float(np.dot(fractions, copies))]
    elif len(states) > 1:
        if given is not None:
            raise ValueError("Subclonal CN requires multiplicity in each state")
        raise ResourceUnavailable("Subclonal CN requires state-specific mutation multiplicities")
    elif given is not None:
        mults = [numeric(given, .000001, numbers[0])]
    elif config.get("inferMultiplicity") is True:
        if not float(numbers[0]).is_integer():
            raise ValueError("Fractional CN requires explicit mixture states for multiplicity inference")
        mults = list(range(1, int(numbers[0])+1))
    else:
        raise ResourceUnavailable("Supply multiplicity or explicitly enable inference")
    if not mults or min(mults) <= 0:
        raise ValueError("Mutation-bearing copies required")
    depth, alt = item["totalReadDepth"], item["alternateReadCount"]
    if depth is None or alt is None or depth == 0:
        raise MissingJointObservations("Require positive depth and an explicit alternate count at every locus")
    if any(isinstance(v, bool) or not isinstance(v, int) for v in (depth, alt)) or not 0 <= alt <= depth:
        raise ValueError("Invalid allele counts")
    if item["vaf"] is not None and abs(item["vaf"]-alt/depth) > .5/depth+1e-6:
        raise ValueError("VAF conflicts with allele counts")
    if item["filters"] and item["filters"] != ["PASS"]:
        raise ValueError("Resolve filtered calls")
    denominator = purity*average+(1-purity)*normal
    if denominator <= 0:
        raise ValueError("Zero allele denominator")
    probabilities = np.array([GRID*purity*m/denominator for m in mults])
    likelihood = binom.logpmf(alt, depth, probabilities)
    likelihood[probabilities > 1] = -np.inf
    if not np.isfinite(likelihood).any():
        raise ValueError("No compatible count likelihood")
    # Uniform prior across supplied genotype alternatives and CCF grid.
    joint = np.exp(likelihood-logsumexp(likelihood))
    posterior = joint.sum(axis=0)
    interval = GRID[np.searchsorted(np.cumsum(posterior), [.025, .975]).clip(0, 500)]
    return {"mutationId": item["mutationId"], "mean": float(posterior@GRID),
            "interval": interval.tolist(), "multiplicitySupport": [
                {"multiplicity": m, "weight": float(w)} for m, w in zip(mults, joint.sum(axis=1), strict=True)],
            "posterior": posterior, "boundaryMass": float(posterior[-1])}


def forests(centers, maximum=128):
    """Exact point feasibility retained for existing callers."""
    accepted, truncated, _ = enumerate_forests(centers, centers, maximum=maximum)
    return accepted, truncated


def cluster_vectors(x, seed=42):
    if len(x) < 4 or np.max(np.ptp(x, axis=0)) < 1e-8:
        return np.zeros(len(x), dtype=int)
    models = [GaussianMixture(k, random_state=seed, n_init=5, reg_covar=1e-5).fit(x)
              for k in range(1, min(5, len(x)//3, len(np.unique(x, axis=0)))+1)]
    models = [m for m in models if m.converged_]
    if not models:
        raise ValueError("No converged joint model")
    return min(models, key=lambda m:m.bic(x)).predict(x)


def report(request, seed=42):
    profile = request["profile"]
    samples = sorted(profile["sampleMetadata"], key=lambda s:s["sampleId"])
    configs = {sample["sampleId"]: clonality_config(sample) for sample in samples}
    if len(profile["mutations"]) > 10000:
        raise ValueError("Joint inference supports at most 10000 locus-sample observations")
    if not 1 <= len(samples) <= 16 or len({s["sampleId"] for s in samples}) != len(samples):
        raise ValueError("Require 1â€“16 distinct samples")
    focus = configs[samples[0]["sampleId"]].get("focusSampleId")
    if focus is None and len(samples) == 1:
        focus = samples[0]["sampleId"]
    if not isinstance(focus, str) or focus not in {s["sampleId"] for s in samples}:
        raise ValueError("Explicit focusSampleId required on first sorted sample")
    table = {}
    all_ids = set()
    builds = set()
    for item in profile["mutations"]:
        if item["mutationId"] in all_ids:
            raise ValueError("Duplicate mutation IDs")
        all_ids.add(item["mutationId"])
        builds.add(item["genomeBuild"])
        key = (item["chromosome"].removeprefix("chr"), item["position"],
               item["endPosition"], item["referenceAllele"], item["alternateAllele"])
        sample = next((s for s in samples if s["sampleId"] == item["sampleId"]), None)
        if sample is None or item["genomeBuild"] != sample["genomeBuild"]:
            raise ValueError("Sample identity/build mismatch")
        group = table.setdefault(key, {})
        if item["sampleId"] in group:
            raise ValueError("Duplicate locus observation")
        try:
            group[item["sampleId"]] = observation(item, sample, profile["copyNumberSegments"])
        except MissingJointObservations:
            group[item["sampleId"]] = {"mutationId": item["mutationId"], "missingReason": "READ_COUNTS_UNAVAILABLE"}
    if len(builds) != 1 or not table or len(table) > 5000:
        raise ValueError("Require one build and 1â€“5000 loci")
    sample_ids = [sample["sampleId"] for sample in samples]
    observations = [
        [group.get(sample_id, {"mutationId": None, "missingReason": "LOCUS_UNOBSERVED"})
         for sample_id in sample_ids]
        for _, group in sorted(table.items())
    ]
    x = np.array([[obs.get("mean", np.nan) for obs in locus] for locus in observations])
    complete_samples = np.isfinite(x).all(axis=0)
    if not complete_samples.any():
        raise MissingJointObservations("Require a measured observation at every locus in at least one sample")
    features = x if complete_samples.all() else x[:, complete_samples]
    labels = cluster_vectors(features, seed)
    groups = sorted(set(labels), key=lambda label: tuple(-features[labels == label].mean(axis=0)))
    centers = np.full((len(groups), len(samples)), np.nan)
    centers[:, complete_samples] = [features[labels == label].mean(axis=0) for label in groups]
    draws = np.full((*centers.shape, DRAW_COUNT), np.nan)
    rng = np.random.default_rng(seed)
    observed_counts = {}
    clones = []
    focus_index = sample_ids.index(focus)
    for index, label in enumerate(groups):
        members = [locus for locus, member in zip(observations, labels, strict=True) if member == label]
        for sample_index in range(len(samples)):
            measured = [locus[sample_index] for locus in members if "posterior" in locus[sample_index]]
            observed_counts[index, sample_index] = (len(measured), len(members) - len(measured))
            if not measured:
                continue
            if not complete_samples[sample_index]:
                centers[index, sample_index] = np.mean([obs["mean"] for obs in measured])
            sample_draws = np.zeros(DRAW_COUNT)
            for obs in measured:
                grid_indices = np.searchsorted(np.cumsum(obs["posterior"]), rng.random(DRAW_COUNT))
                sample_draws += GRID[grid_indices.clip(0, len(GRID) - 1)]
            draws[index, sample_index] = sample_draws / len(measured)
        prevalence = centers[index, focus_index]
        clones.append({
            "cloneId": f"clone-{index + 1}",
            "parentCloneId": None,
            "cellularPrevalence": float(prevalence) if np.isfinite(prevalence) else None,
            "exclusivePopulationFraction": None,
            "classification": "UNRESOLVED",
            "confidence": None,
            "mutationIds": [obs["mutationId"] for locus in members for obs in locus if obs["mutationId"] is not None],
        })
    canonical = annotate({
        "schemaVersion": "1.0.0", "analysisId": request["analysisId"], "clones": clones,
        "alternativeTrees": [], "reconstructionConfidence": None,
        "assumptions": [
            "Joint GMM fits mean CCF vectors from complete sample columns; measured CCFs from all samples constrain topology",
            "Projection uses focus sample " + focus,
            "Binomial reads on a uniform physical CCF grid with equal prior weight per multiplicity alternative",
            "Purity, normal copy number, and tumour CN states and fractions are fixed",
            "CN-state fractions are independent of mutation carrier status; state-specific multiplicities define expected mutant copies",
            "Topology support is the fraction of joint draws satisfying infinite-sites constraints in every sample; it is not ancestry confidence",
        ],
        "warnings": [{
            "code": "CONDITIONAL_JOINT_INFERENCE",
            "message": "Cluster and model uncertainty are not included; biological ancestry remains unvalidated.",
        }],
    }, sample_ids=sample_ids, focus=focus_index, centers=centers, draws=draws,
       method="joint-binomial-grid", tree_prefix="joint", observed_counts=observed_counts)
    diagnostics = canonical["phylogenyDiagnostics"]
    sample_rows = [diagnostics["prevalences"][start:start + len(samples)]
                   for start in range(0, len(diagnostics["prevalences"]), len(samples))]
    return {
        "result": canonical, "focusSampleId": focus, "sampleIds": sample_ids,
        "prevalences": [[row["cellularPrevalence"] for row in rows] for rows in sample_rows],
        "intervals": [
            [[row["interval"][bound] if row["interval"] is not None else None for row in rows]
             for bound in range(2)] for rows in sample_rows
        ],
        "topologyConditionalSupport": [row["conditionalSupport"] for row in diagnostics["topologySupport"]],
        "truncated": diagnostics["enumerationTruncated"],
        "observations": [
            [{k: v for k, v in obs.items() if k != "posterior"} for obs in locus]
            for locus in observations
        ],
        "multiplicityWeighting": "Equal discrete prior across allowed multiplicities; binomial likelihood integrated over the uniform physical CCF grid",
        "clinicalValidation": False,
    }
