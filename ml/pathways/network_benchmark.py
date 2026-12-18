"""Measure separate pathway network stages without changing frozen benchmarks."""

import argparse
import json
from pathlib import Path

import numpy as np

from ml.profiling.benchmark import environment, measure

from .network import NetworkParameters, PathwayIndex, Walk
from .references import load
from .string_graph import _graph, _panel_graph, _resources, load_graph


def run(scope):
    def load_summary():
        graph = load_graph(scope=scope)
        return {
            "genes": graph.genes,
            "audit": dict(graph.audit),
            "provenance": dict(graph.provenance),
        }

    def reset():
        for cache in (_graph, _panel_graph, _resources):
            cache.cache_clear()

    graph = load_graph(scope=scope)
    walk = Walk(graph)
    index = PathwayIndex(load(), graph.genes)
    genes = {"BRCA1", "BRCA2", "RAD51", "PALB2", "BARD1", "RAD51C", "RAD51D"}
    seed = np.array([float(gene in genes) for gene in graph.genes])
    seed /= seed.sum()
    background = np.full_like(seed, 1 / len(seed))
    params = NetworkParameters()

    def propagate():
        return walk.solve(seed, params)

    propagated, _ = propagate()
    expected, _ = walk.solve(background, params)
    size = {"nodes": len(graph.genes), "undirectedEdges": graph.adjacency().nnz // 2}
    return {
        "scope": scope,
        "environment": environment(),
        "coldGraphLoad": measure(load_summary, size, n=7, reset=reset),
        "warmGraphLoad": measure(load_summary, size, n=30),
        "sparsePropagation": measure(
            propagate, {**size, "seedCount": int(seed.astype(bool).sum())}, n=40
        ),
        "pathwayAggregation": measure(
            lambda: index.aggregate(propagated, expected, {}),
            {**size, "pathwayCount": len(index.rows)},
            n=40,
        ),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--scope", choices=("panel", "full"), default="panel")
    args = parser.parse_args()
    result = run(args.scope)
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write("\n")
