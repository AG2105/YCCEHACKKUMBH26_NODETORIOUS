"""Measure topology recovery on synthetic bulk samples with known trees."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np
from app.services.joint_clonality import report

FIXTURE = (
    Path(__file__).resolve().parents[2]
    / "contracts/fixtures/ProfileAnalysisRequest.valid.json"
)
TRUTHS = {
    "linear": (
        (-1, 0, 1),
        [[0.95, 0.92, 0.90], [0.72, 0.80, 0.57], [0.58, 0.38, 0.51]],
    ),
    "branching": (
        (-1, 0, 0),
        [[0.94, 0.94, 0.94], [0.62, 0.16, 0.49], [0.16, 0.65, 0.30]],
    ),
}


def synthetic_request(prevalences, depth, rng):
    request = json.loads(FIXTURE.read_text(encoding="utf-8"))
    profile = request["profile"]
    template = profile["sampleMetadata"][0]
    profile["sampleMetadata"] = []
    profile["copyNumberSegments"] = []
    prototype = profile["mutations"][0]
    profile["mutations"] = []
    memberships = [set() for _ in prevalences]
    for sample_index in range(len(prevalences[0])):
        sample_id = f"sample-{sample_index}"
        multiplicities = {}
        profile["sampleMetadata"].append(
            deepcopy(template)
            | {
                "sampleId": sample_id,
                "tumourPurity": 0.8,
                "metadata": {
                    "clonality": {
                        "focusSampleId": "sample-0",
                        "mutationMultiplicities": multiplicities,
                    }
                },
            }
        )
        for clone, values in enumerate(prevalences):
            for marker in range(12):
                position = 100 + 12 * clone + marker
                mutation_id = f"{sample_id}-{position}"
                probability = 0.4 * values[sample_index]
                alternate = (
                    int(rng.binomial(depth, probability))
                    if rng is not None
                    else round(depth * probability)
                )
                profile["mutations"].append(
                    prototype
                    | {
                        "mutationId": mutation_id,
                        "sampleId": sample_id,
                        "position": position,
                        "endPosition": position,
                        "totalCopyNumber": 2,
                        "totalReadDepth": depth,
                        "alternateReadCount": alternate,
                        "referenceReadCount": depth - alternate,
                        "vaf": alternate / depth,
                    }
                )
                multiplicities[mutation_id] = 1
                memberships[clone].add(mutation_id)
    return request, memberships


def recovery(result, memberships, parents):
    truth_by_membership = {
        frozenset(members): i for i, members in enumerate(memberships)
    }
    clones = result["clones"]
    labels = {
        clone["cloneId"]: truth_by_membership.get(frozenset(clone["mutationIds"]))
        for clone in clones
    }
    exact_clusters = set(labels.values()) == set(range(len(memberships))) and len(
        clones
    ) == len(memberships)
    if not exact_clusters:
        return False, False, False
    edges = {(parent, child) for child, parent in enumerate(parents) if parent >= 0}
    feasible = any(
        {
            (labels[edge["parentCloneId"]], labels[edge["childCloneId"]])
            for edge in tree["edges"]
        }
        == edges
        for tree in result["alternativeTrees"]
    )
    selected = {
        (labels[clone["parentCloneId"]], labels[clone["cloneId"]])
        for clone in clones
        if clone["parentCloneId"] is not None
    }
    return exact_clusters, feasible, selected == edges


def run(seed=731, repeats=12):
    rng = np.random.default_rng(seed)
    results = []
    for name, (parents, prevalences) in TRUTHS.items():
        for depth in (4096, 512, 96, 32):
            totals = np.zeros(3, dtype=int)
            for _ in range(repeats):
                request, memberships = synthetic_request(prevalences, depth, rng)
                totals += recovery(report(request)["result"], memberships, parents)
            results.append(
                {
                    "truth": name,
                    "depth": depth,
                    "replicates": repeats,
                    "exactClusters": int(totals[0]),
                    "truthAmongCandidates": int(totals[1]),
                    "truthSelected": int(totals[2]),
                }
            )
    return {
        "seed": seed,
        "markersPerClone": 12,
        "samples": 3,
        "readModel": "binomial",
        "results": results,
        "biologicalAncestryValidated": False,
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
