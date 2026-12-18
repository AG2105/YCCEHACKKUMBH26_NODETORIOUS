import networkx as nx
import pytest

from app.engines.pathways.propagation import propagate


def test_restart():
    scores = propagate(nx.path_graph(["a", "b", "c"]), {"a": 1}, restart=0.5)
    assert sum(scores.values()) == pytest.approx(1)
    assert scores["a"] > scores["b"] > scores["c"] > 0


def test_unknown_seed():
    with pytest.raises(ValueError):
        propagate(nx.Graph(), {"unknown": 1})


def test_negative_edge():
    graph = nx.Graph()
    graph.add_edge("a", "b", weight=-1)
    with pytest.raises(ValueError):
        propagate(graph, {"a": 1})
