from pathlib import Path

import networkx as nx


def load_string(path: Path) -> nx.Graph:
    """TODO Resolve STRING identifiers and scale confidence weights."""
    raise NotImplementedError("load_string")


def load_reactome(path: Path) -> dict[str, set[str]]:
    """TODO Map human gene symbols to Reactome stable IDs."""
    raise NotImplementedError("load_reactome")
