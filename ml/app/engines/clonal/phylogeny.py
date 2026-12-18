"""Bounded enumeration of feasible trees under the infinite-sites sum rule."""
from copy import deepcopy
from itertools import product
from typing import Any


def candidates(clones: list[dict[str, Any]], limit: int = 128) -> tuple[list[dict], bool]:
    """Enumerate trees for strictly ordered prevalences, preserving supplied edges.

    A virtual unobserved root has prevalence one. Direct siblings are disjoint.
    Similar prevalence or unknown values prevent unique ordering. Enumeration
    is exhaustive only when truncated is false. No probability ranking is used.
    """
    if not clones or len(clones) > 7:
        raise ValueError("Feasible-tree baseline supports one to seven clusters")
    by_id = {clone["cloneId"]: clone for clone in clones}
    if len(by_id) != len(clones):
        raise ValueError("Duplicate clone IDs")
    if any(clone["cellularPrevalence"] is None for clone in clones):
        return [], False
    ordered = sorted(clones, key=lambda c: (-c["cellularPrevalence"], c["cloneId"]))
    options = []
    for index, clone in enumerate(ordered):
        known = clone["parentCloneId"]
        if known is not None:
            if known not in by_id:
                raise ValueError("Unknown parent")
            possible = [known]
        else:
            possible = [None] + [
                parent["cloneId"] for parent in ordered[:index]
                if parent["cellularPrevalence"] > clone["cellularPrevalence"] + 1e-6
            ]
        options.append(possible)
    trees = []
    for chosen in product(*options):
        parents = dict(zip((clone["cloneId"] for clone in ordered), chosen, strict=True))
        valid = True
        for clone_id in parents:
            seen, cursor = set(), clone_id
            while cursor is not None:
                if cursor in seen:
                    valid = False
                    break
                seen.add(cursor)
                cursor = parents.get(cursor)
        if not valid:
            continue
        child_mass = {key: 0.0 for key in [None, *by_id]}
        for clone in ordered:
            child_mass[parents[clone["cloneId"]]] += clone["cellularPrevalence"]
        if child_mass[None] > 1 + 1e-6:
            continue
        if any(child_mass[key] > clone["cellularPrevalence"] + 1e-6
               for key, clone in by_id.items()):
            continue
        if any(
            clone["exclusivePopulationFraction"] is not None and abs(
                clone["exclusivePopulationFraction"]
                - (clone["cellularPrevalence"] - child_mass[key])
            ) > 1e-6 for key, clone in by_id.items()
        ):
            continue
        trees.append({
            "treeId": f"candidate-{len(trees)+1}",
            "edges": [
                {"parentCloneId": parent, "childCloneId": key}
                for key, parent in parents.items() if parent is not None
            ],
            "confidence": None,
        })
        if len(trees) > limit:
            return trees[:limit], True
    return trees, False


def annotate(result: dict[str, Any]) -> dict[str, Any]:
    """Expose feasible alternatives without selecting an arbitrary tree."""
    output = deepcopy(result)
    prevalences = [clone["cellularPrevalence"] for clone in output["clones"]]
    if all(value is not None for value in prevalences) and any(
        abs(first-second) <= 1e-6
        for i, first in enumerate(prevalences) for second in prevalences[i+1:]
    ):
        output["warnings"].append({
            "code": "EQUAL_PREVALENCE_AMBIGUITY",
            "message": "Equal prevalences cannot establish parent ordering; supplied edges retained",
        })
        return output
    trees, truncated = candidates(output["clones"])
    output["alternativeTrees"] = trees
    if any(clone["cellularPrevalence"] is None for clone in output["clones"]):
        output["warnings"].append({
            "code": "PREVALENCE_UNAVAILABLE",
            "message": "Feasible topology enumeration requires all cellular prevalences",
        })
        return output
    if not trees:
        output["warnings"].append({
            "code": "NO_FEASIBLE_TREE",
            "message": "No tree satisfies supplied prevalences and sum constraints",
        })
    elif len(trees) == 1 and not truncated:
        parents = {edge["childCloneId"]: edge["parentCloneId"] for edge in trees[0]["edges"]}
        for clone in output["clones"]:
            parent_id = parents.get(clone["cloneId"])
            clone["parentCloneId"] = parent_id
            if parent_id is not None:
                clone["classification"] = "BRANCH"
            children = [c for c in output["clones"]
                        if parents.get(c["cloneId"]) == clone["cloneId"]]
            clone["exclusivePopulationFraction"] = max(
                0.0, clone["cellularPrevalence"]
                - sum(c["cellularPrevalence"] for c in children)
            )
        output["assumptions"].append(
            "Unique feasible topology conditional on exact CCF point estimates and infinite sites"
        )
    output["warnings"].append({
        "code": "TREE_ENUMERATION_TRUNCATED" if truncated else "CONDITIONAL_TREE_ENUMERATION",
        "message": "Feasible trees use exact point estimates, not a posterior phylogeny",
    })
    return output
