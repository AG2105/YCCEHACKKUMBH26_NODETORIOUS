"""Deterministic infinite-sites forest feasibility for clone-by-sample CCFs."""

from collections import Counter
from copy import deepcopy
from itertools import product

import numpy as np

TOLERANCE = 1e-6
DRAW_COUNT = 128
SEARCH_LIMIT = 50_000
RESULT_LIMIT = 128


def _postorder(children, root):
    """A complete traversal from the virtual root exists only for an acyclic forest."""
    order = []

    def visit(parent):
        for child in children[parent]:
            visit(child)
        if parent != root:
            order.append(parent)

    visit(root)
    return order


def _fits_points(values, children, fixed, focus):
    """Check complete point matrices, including an optional draw axis."""
    k = len(children) - 1
    valid = (values[children[k]].sum(axis=0) <= 1 + TOLERANCE).all(axis=0)
    for parent, direct in enumerate(children[:k]):
        remainder = values[parent] - values[direct].sum(axis=0)
        valid &= (remainder >= -TOLERANCE).all(axis=0)
        if fixed[parent] is not None:
            valid &= np.abs(remainder[focus] - fixed[parent]) <= TOLERANCE
    return valid


def enumerate_forests(
    lower,
    upper,
    *,
    fixed_parents=None,
    fixed_fractions=None,
    focus=0,
    maximum=RESULT_LIMIT,
    search_limit=SEARCH_LIMIT,
):
    """Return interval-feasible parent vectors, truncation and rejection counts.

    Each subtree can attain a continuous prevalence range. Its lower endpoint
    must cover the sum of the minima of its disjoint child subtrees. With a
    fixed exclusive fraction, its upper endpoint is also constrained by the sum
    of the children's maxima. Samples have independent bounds but share edges.
    """
    lower, upper = np.asarray(lower), np.asarray(upper)
    if (
        lower.ndim != 2
        or upper.shape != lower.shape
        or not 1 <= lower.shape[0] <= 7
        or not 1 <= lower.shape[1] <= 16
        or not np.isfinite(lower).all()
        or not np.isfinite(upper).all()
        or (lower < 0).any()
        or (upper > 1).any()
        or (lower > upper).any()
        or maximum < 1
        or search_limit < 1
        or not 0 <= focus < lower.shape[1]
    ):
        raise ValueError("Require ordered physical CCF bounds for one to seven clones")
    k = len(lower)
    fixed = [None] * k if fixed_fractions is None else fixed_fractions
    required = [None] * k if fixed_parents is None else fixed_parents
    if len(fixed) != k or len(required) != k:
        raise ValueError("Clone constraints must align with prevalence bounds")
    rejected = Counter()
    options = []
    for child, known in enumerate(required):
        if known is not None and not 0 <= known < k:
            raise ValueError("Unknown parent")
        possible = []
        if known is None:
            possible.append(-1)
        for parent in [known] if known is not None else range(k):
            if parent == child:
                continue
            if np.any(upper[parent] + TOLERANCE < lower[child]):
                rejected["parentPrevalenceEdges"] += 1
            else:
                possible.append(parent)
        options.append(possible)

    accepted = []
    for index, parents in enumerate(product(*options)):
        if index >= search_limit:
            return accepted, True, dict(rejected)
        children = [[] for _ in range(k + 1)]
        for child, parent in enumerate(parents):
            children[parent].append(child)
        order = _postorder(children, k)
        if len(order) != k:
            rejected["cycles"] += 1
            continue
        lo, hi = lower.copy(), upper.copy()
        for node in order:
            child_minimum = lo[children[node]].sum(axis=0)
            if fixed[node] is not None:
                child_minimum[focus] += fixed[node]
                hi[node, focus] = min(
                    hi[node, focus], hi[children[node], focus].sum() + fixed[node]
                )
            lo[node] = np.maximum(lo[node], child_minimum)
            if np.any(lo[node] > hi[node] + TOLERANCE):
                rejected["childSumsOrExclusiveFractions"] += 1
                break
        else:
            if np.any(lo[children[k]].sum(axis=0) > 1 + TOLERANCE):
                rejected["rootMass"] += 1
                continue
            if len(accepted) == maximum:
                return accepted, True, dict(rejected)
            accepted.append(list(parents))
    return accepted, False, dict(rejected)


def candidates(clones, limit=RESULT_LIMIT):
    """Compatibility entry point for callers supplying exact single-sample CCF."""
    result = annotate(
        {"clones": clones, "alternativeTrees": [], "warnings": [], "assumptions": []},
        maximum=limit,
    )
    return result["alternativeTrees"], any(
        warning["code"] == "TREE_ENUMERATION_TRUNCATED"
        for warning in result["warnings"]
    )


def annotate(
    result,
    *,
    sample_ids=None,
    focus=0,
    centers=None,
    draws=None,
    method="exact-supplied-prevalence",
    tree_prefix="candidate",
    maximum=RESULT_LIMIT,
    search_limit=SEARCH_LIMIT,
    observed_counts=None,
):
    """Apply the same forest search to exact, single-sample and joint measurements."""
    output = deepcopy(result)
    clones = output["clones"]
    ids = [clone["cloneId"] for clone in clones]
    if not 1 <= len(ids) <= 7 or len(set(ids)) != len(ids):
        raise ValueError("Require one to seven distinct clone IDs")
    by_id = {clone_id: index for index, clone_id in enumerate(ids)}
    required = []
    for clone in clones:
        parent = clone["parentCloneId"]
        if parent is not None and parent not in by_id:
            raise ValueError("Unknown parent")
        required.append(by_id.get(parent))
    fixed = [clone["exclusivePopulationFraction"] for clone in clones]
    points = np.asarray(
        [[clone["cellularPrevalence"]] for clone in clones]
        if centers is None
        else centers,
        dtype=float,
    )
    complete_points = np.isfinite(points).all()
    complete_observations = observed_counts is None or all(
        missing == 0 for observed, missing in observed_counts.values()
    )
    lower, upper = points.copy(), points.copy()
    measured = np.zeros(points.shape, dtype=bool)
    interval_bounds = {}
    if draws is not None:
        if (
            draws.ndim != 3
            or draws.shape[:2] != points.shape
            or not 1 <= draws.shape[2] <= DRAW_COUNT
        ):
            raise ValueError("Read-count draws must align with clone and sample IDs")
        measured = np.isfinite(draws).all(axis=2)
        if measured.any():
            lower[measured], upper[measured] = np.quantile(
                draws[measured], [0.025, 0.975], axis=1
            )
            interval_bounds = {
                (i, j): [float(lower[i, j]), float(upper[i, j])]
                for i, j in zip(*np.where(measured), strict=True)
            }
        # Retain the supplied/estimated CCF alongside the conditional interval.
        # Expanding only the search box keeps compatible point trees eligible.
        lower = np.minimum(lower, points)
        upper = np.maximum(upper, points)

    if complete_points or observed_counts is not None:
        parents, truncated, rejected = enumerate_forests(
            np.nan_to_num(lower, nan=0),
            np.nan_to_num(upper, nan=1),
            fixed_parents=required,
            fixed_fractions=fixed,
            focus=focus,
            maximum=maximum,
            search_limit=search_limit,
        )
    else:
        parents, truncated, rejected = [], False, {}
    supports = []
    trees = []
    point_feasible = []
    for index, vector in enumerate(parents, 1):
        children = [[] for _ in range(len(ids) + 1)]
        for child, parent in enumerate(vector):
            children[parent].append(child)
        fits = (
            bool(_fits_points(points, children, fixed, focus))
            if complete_points
            else None
        )
        point_feasible.append(fits)
        # An exact caller-supplied fraction is a constraint, not a draw from a
        # frequency model. A continuous draw has zero mass at an exact fraction.
        count = (
            int(np.count_nonzero(_fits_points(draws, children, fixed, focus)))
            if complete_observations
            and measured.all()
            and all(value is None for value in fixed)
            else None
        )
        tree_id = f"{tree_prefix}-{index}"
        trees.append(
            {
                "treeId": tree_id,
                "edges": [
                    {"parentCloneId": ids[parent], "childCloneId": ids[child]}
                    for child, parent in enumerate(vector)
                    if parent >= 0
                ],
                "confidence": None,
            }
        )
        supports.append(
            {
                "treeId": tree_id,
                "pointFeasible": fits,
                "conditionalSupport": count / draws.shape[2]
                if count is not None
                else None,
            }
        )
    output["alternativeTrees"] = trees
    if (
        len(trees) == 1
        and not truncated
        and complete_observations
        and point_feasible[0]
    ):
        vector = parents[0]
        for index, (clone, parent) in enumerate(zip(clones, vector, strict=True)):
            clone["parentCloneId"] = ids[parent] if parent >= 0 else None
            if parent >= 0:
                clone["classification"] = "BRANCH"
            if fixed[index] is None:
                children = [
                    j for j, candidate in enumerate(vector) if candidate == index
                ]
                clone["exclusivePopulationFraction"] = max(
                    0.0, float(points[index, focus] - points[children, focus].sum())
                )
        output["assumptions"].append(
            "Exclusive fractions use point CCFs under the unique feasible topology"
        )

    def warn(code, message):
        output["warnings"].append({"code": code, "message": message})

    if not complete_observations:
        warn(
            "JOINT_OBSERVATIONS_INCOMPLETE",
            "Some locus–sample counts are unavailable. Feasibility uses measured CCFs and leaves unmeasured prevalences unconstrained; support and new exclusive fractions are unavailable.",
        )
    elif not measured.all():
        warn(
            "TREE_READ_COUNT_SUPPORT_UNAVAILABLE",
            "Conditional support requires compatible allele counts for every clone and sample; available point CCFs are retained.",
        )
    elif any(value is not None for value in fixed):
        warn(
            "TREE_SUPPORT_FIXED_FRACTIONS",
            "Conditional support is unavailable with exact caller-supplied exclusive fractions.",
        )
    if not complete_points and observed_counts is None:
        warn(
            "PREVALENCE_UNAVAILABLE",
            "A missing clone prevalence prevents complete tree feasibility testing.",
        )
    elif truncated:
        warn(
            "TREE_ENUMERATION_TRUNCATED",
            "The search reached its bound; uniqueness and new exclusive fractions are unavailable.",
        )
    elif not trees:
        warn(
            "NO_FEASIBLE_TOPOLOGY",
            "No candidate satisfies the supplied prevalence bounds and infinite-sites constraints.",
        )
    elif len(trees) > 1:
        warn(
            "AMBIGUOUS_TOPOLOGY",
            "Multiple feasible topologies share the available prevalence evidence.",
        )
    elif point_feasible[0] is False:
        warn(
            "INTERVAL_ONLY_TOPOLOGY",
            "The candidate needs prevalences within the intervals; point CCFs do not justify selecting it.",
        )
    if any(
        np.all(np.abs(points[i] - points[j]) <= TOLERANCE)
        for i in range(len(points))
        for j in range(i)
    ):
        warn(
            "EQUAL_PREVALENCE_AMBIGUITY", "Tied prevalences cannot establish ancestry."
        )

    if sample_ids is not None:
        output["phylogenyDiagnostics"] = {
            "method": method,
            "focusSampleId": sample_ids[focus],
            "prevalences": [
                {
                    "cloneId": clone_id,
                    "sampleId": sample_id,
                    "cellularPrevalence": float(points[i, j])
                    if np.isfinite(points[i, j])
                    else None,
                    "interval": interval_bounds.get((i, j)),
                    **(
                        {
                            "observedMutations": observed_counts[i, j][0],
                            "missingMutations": observed_counts[i, j][1],
                        }
                        if observed_counts is not None
                        else {}
                    ),
                }
                for i, clone_id in enumerate(ids)
                for j, sample_id in enumerate(sample_ids)
            ],
            "topologySupport": supports,
            "drawCount": draws.shape[2] if measured.any() else 0,
            "enumerationTruncated": truncated,
            "rejections": rejected,
        }
    return output
