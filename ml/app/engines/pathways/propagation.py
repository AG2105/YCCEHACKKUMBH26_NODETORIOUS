import math

import networkx as nx


def propagate(
    graph: nx.Graph, seeds: dict[str, float], restart: float = 0.15
) -> dict[str, float]:
    """NetworkX baseline primitive for a prevalidated weighted graph."""
    if not 0 < restart <= 1:
        raise ValueError("Expected restart in (0, 1]")
    if not seeds or not any(seeds.values()) or any(
        gene not in graph or not math.isfinite(value) or value < 0
        for gene, value in seeds.items()
    ):
        raise ValueError("Expected mapped nonnegative seeds with positive mass")
    if any(
        not math.isfinite(weight) or weight < 0
        for _, _, weight in graph.edges(data="weight", default=1.0)
    ):
        raise ValueError("Expected nonnegative finite edge weights")
    return nx.pagerank(
        graph, alpha=1 - restart, personalization=seeds, weight="weight"
    )
