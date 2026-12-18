"""Conditional joint inference using discrete CCF likelihoods and feasible forests."""
from itertools import product

import numpy as np
from scipy.special import logsumexp
from scipy.stats import binom
from sklearn.mixture import GaussianMixture

from app.core.exceptions import ResourceUnavailable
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
        normal = normal_copy_numbers.get(chrom)
        if normal is None:
            raise ResourceUnavailable("Explicit normal X/Y copy number required; PAR loci need locus overrides")
        normal = normal_by_mutation.get(item["mutationId"], normal)
    else:
        normal = 2
    normal = numeric(normal, 0, 4)
    copy_number_states = mapping_setting(config, "copyNumberStates")
    states = copy_number_states.get(item["mutationId"])
    if states is None:
        cn = item["totalCopyNumber"]
        if cn is None:
            matches = [s for s in segments if s["sampleId"] == sample["sampleId"]
                       and s["chromosome"] == item["chromosome"] and s["genomeBuild"] == item["genomeBuild"]
                       and s["startPosition"] <= item["position"] <= item["endPosition"] <= s["endPosition"]]
            if len(matches) != 1:
                raise ResourceUnavailable("Unambiguous local copy number required")
            cn = matches[0]["totalCopyNumber"]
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
    if any(isinstance(v, bool) or not isinstance(v, int) for v in (depth, alt)) or not 0 <= alt <= depth or depth <= 0:
        raise ResourceUnavailable("Positive depth and alternate counts required")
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
    if (centers.ndim != 2 or not 1 <= len(centers) <= 7 or maximum < 1
            or not np.isfinite(centers).all() or (centers < 0).any() or (centers > 1).any()):
        raise ValueError("Require bounded finite clone-by-sample prevalences")
    k = len(centers)
    choices = [[-1]+[p for p in range(k) if p != child and np.all(centers[p] >= centers[child]-1e-8)]
               for child in range(k)]
    accepted = []
    tested = 0
    for parents in product(*choices):
        tested += 1
        if tested > 50000:
            return accepted, True
        cyclic = False
        for child in range(k):
            seen, p = set(), child
            while p != -1:
                if p in seen:
                    cyclic = True
                    break
                seen.add(p)
                p = parents[p]
            if cyclic:
                break
        if cyclic:
            continue
        if any(np.any(centers[[i for i,p in enumerate(parents) if p == parent]].sum(axis=0)
                      > (np.ones(centers.shape[1]) if parent == -1 else centers[parent])+1e-8)
               for parent in range(-1, k)):
            continue
        accepted.append(list(parents))
        if len(accepted) > maximum:
            return accepted[:maximum], True
    return accepted, False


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
        raise ValueError("Require 1–16 distinct samples")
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
        group[item["sampleId"]] = observation(item, sample, profile["copyNumberSegments"])
    if len(builds) != 1 or not table or len(table) > 5000:
        raise ValueError("Require one build and 1–5000 loci")
    if any(set(group) != {s["sampleId"] for s in samples} for group in table.values()):
        raise ResourceUnavailable("Require explicit counts at every locus in every sample; missing calls are not zero")
    observations = [[group[s["sampleId"]] for s in samples] for _,group in sorted(table.items())]
    x = np.array([[o["mean"] for o in locus] for locus in observations])
    labels = cluster_vectors(x, seed)
    groups = sorted(set(labels), key=lambda k:tuple(-x[labels == k].mean(axis=0)))
    centers = np.array([x[labels == k].mean(axis=0) for k in groups])
    trees, truncated = forests(centers)
    rng = np.random.default_rng(seed)
    support = np.zeros(len(trees))
    intervals = [[] for _ in groups]
    for _ in range(128):
        draw = np.array([[rng.choice(GRID, p=o["posterior"]) for o in locus] for locus in observations])
        means = np.array([draw[labels == k].mean(axis=0) for k in groups])
        for i,row in enumerate(means):
            intervals[i].append(row)
        for i,parents in enumerate(trees):
            valid = all(np.all(means[[j for j,p in enumerate(parents) if p == parent]].sum(axis=0)
                              <= (np.ones(len(samples)) if parent == -1 else means[parent])+1e-8)
                        for parent in range(-1,len(groups)))
            support[i] += valid/128
    focus_index = [s["sampleId"] for s in samples].index(focus)
    unique = len(trees) == 1 and not truncated
    unique_tree = trees[0] if unique else None
    clones = []
    for i,k in enumerate(groups):
        parent = unique_tree[i] if unique_tree is not None else None
        exclusive = None
        if unique_tree is not None:
            children = [j for j, candidate in enumerate(unique_tree) if candidate == i]
            exclusive = centers[i]-centers[children].sum(axis=0)
        clones.append({
            "cloneId": f"clone-{i+1}",
            "parentCloneId": f"clone-{parent+1}" if parent is not None and parent >= 0 else None,
            "cellularPrevalence": float(centers[i,focus_index]),
            "exclusivePopulationFraction": (
                float(max(0,exclusive[focus_index])) if exclusive is not None else None
            ),
            "classification": (
                "BRANCH" if parent is not None and parent >= 0 else "UNRESOLVED"
            ),
            "confidence": None,
            "mutationIds": [
                o["mutationId"] for j,locus in enumerate(observations) if labels[j] == k for o in locus
            ],
        })
    if not trees:
        topology_warning = {
            "code": "NO_FEASIBLE_TOPOLOGY",
            "message": "No candidate forest satisfies the supplied sample prevalences and infinite-sites constraints",
        }
    elif truncated:
        topology_warning = {
            "code": "TREE_ENUMERATION_TRUNCATED",
            "message": "Candidate forest enumeration reached its bound; no arbitrary tree selected",
        }
    else:
        topology_warning = {
            "code": "JOINT_ENUMERATION",
            "message": "Candidate forests remain conditional; no arbitrary tree selected",
        }
    canonical = {"schemaVersion": "1.0.0", "analysisId": request["analysisId"], "clones": clones,
                 "alternativeTrees": [{"treeId": f"joint-{i+1}", "confidence": None,
                    "edges": [{"parentCloneId": f"clone-{p+1}", "childCloneId": f"clone-{j+1}"}
                              for j,p in enumerate(parents) if p >= 0]} for i,parents in enumerate(trees)],
                 "reconstructionConfidence": None,
                 "assumptions": ["Joint GMM clusters posterior-mean CCF across samples",
                    "Projection uses focus sample "+focus,
                    "Uniform discrete genotype and CCF priors, fixed purity and supplied CN states",
                    "CN-state fractions are independent of mutation carrier status; state-specific multiplicities define expected mutant copies per state",
                    "Infinite sites and sum constraints; uncertainty conditions on fixed cluster membership"],
                 "warnings": [{"code": "CONDITIONAL_JOINT_INFERENCE",
                    "message": "Feasible topology support is not calibrated biological ancestry confidence"},
                    topology_warning]}
    return {"result": canonical, "focusSampleId": focus,
            "sampleIds": [s["sampleId"] for s in samples],
            "prevalences": centers.tolist(),
            "intervals": [np.quantile(values,[.025,.975],axis=0).tolist() for values in intervals],
            "topologyConditionalSupport": support.tolist(), "truncated": truncated,
            "observations": [[{k:v for k,v in o.items() if k != "posterior"} for o in locus] for locus in observations],
            "clinicalValidation": False}
