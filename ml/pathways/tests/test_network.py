import gzip
import hashlib
import io
import json

import networkx as nx
import numpy as np
import pytest

from ml.app.engines.pathways.propagation import propagate as networkx_propagate
from ml.pathways import engine, string_graph
from ml.pathways.network import (
    MutationEvidence,
    NetworkParameters,
    NetworkRequest,
    Walk,
    analyze,
)
from ml.pathways.references import Reference
from ml.pathways.string_graph import graph_from_edges, protein_mapping, read_edges


@pytest.fixture
def fixture():
    graph = graph_from_edges(
        ("A", "B", "C", "D", "E"),
        np.array([0, 1]),
        np.array([1, 2]),
        np.array([900, 500]),
        400,
        True,
    )
    ref = Reference(
        {"A", "B", "C", "D", "E", "F"},
        {
            "one": ("distal", {"C"}),
            "two": ("seed and distal", {"A", "C"}),
            "three": ("isolated", {"D", "E", "F"}),
            "four": ("empty", set()),
        },
        [],
        [],
    )
    return graph, ref


@pytest.mark.parametrize("restart", [0.15, 0.35, 0.7, 1.0])
def test_sparse_solution_matches_dense_linear_solve_and_networkx(fixture, restart):
    graph, _ = fixture
    walk = Walk(graph)
    seed = np.array([0.7, 0.0, 0.1, 0.2, 0.0])
    params = NetworkParameters(restart, 1e-12, 300)
    dense = graph.adjacency().toarray()
    dense[3, 3] = dense[4, 4] = 1.0
    transition = dense / dense.sum(axis=0)
    expected = np.linalg.solve(np.eye(5) - (1 - restart) * transition, restart * seed)
    actual, convergence = walk.solve(seed, params)
    np.testing.assert_allclose(actual, expected, atol=1e-12, rtol=0)
    assert (
        convergence["converged"]
        and (actual >= 0).all()
        and actual.sum() == pytest.approx(1.0)
    )
    nx_graph = nx.relabel_nodes(
        nx.from_numpy_array(dense), dict(enumerate(graph.genes))
    )
    if restart >= 0.35:
        nx_result = networkx_propagate(
            nx_graph, dict(zip(graph.genes, seed, strict=True)), restart
        )
        assert dict(zip(graph.genes, actual, strict=True)) == pytest.approx(
            nx_result, abs=1e-5
        )


def test_evidence_attribution_and_order(fixture):
    graph, ref = fixture
    evidence = (
        MutationEvidence("1", "A"),
        MutationEvidence("2", "B", "missense"),
        MutationEvidence("1", "A"),
        MutationEvidence("4", "F"),
        MutationEvidence("5", None),
        MutationEvidence("6", "UNKNOWN"),
    )
    request = NetworkRequest(evidence, attribution_genes=("C", "F", "E"))
    result = analyze(request, ref, graph)
    assert result == analyze(
        NetworkRequest(evidence[::-1], attribution_genes=("C", "F", "E")), ref, graph
    )
    assert result["enrichment"] == engine.analyze(["A", "B", "F"], ref)
    assert result["diagnostics"]["duplicateGeneMutationPairs"] == [["A", "1"]]
    assert result["diagnostics"]["unknownSymbols"] == ["UNKNOWN"]
    assert result["diagnostics"]["missingAnnotationMutationIds"] == ["5"]
    assert result["diagnostics"]["offGraphGenes"] == ["F"]
    assert result["diagnostics"]["propagatedMass"] == pytest.approx(1.0)
    assert sum(
        s["score"] for s in result["attributions"]["C"]["sources"]
    ) == pytest.approx(result["propagatedScores"]["C"])
    assert result["attributions"]["F"]["sources"] == [{"gene": "F", "score": 1 / 3}]
    assert result["attributions"]["E"]["sources"] == []
    distal = next(row for row in result["pathways"] if row["pathwayId"] == "one")
    assert distal["directOverlap"] == [] and distal["network"]["mass"] > 0
    assert all(row["rank"] is None for row in result["pathways"] if not row["size"])


def test_empty_unavailable_and_nonconvergence(fixture):
    graph, ref = fixture
    assert analyze(NetworkRequest(()), ref, graph)["status"] == "no_signal"
    seed = (MutationEvidence("1", "A"),)
    absent = analyze(NetworkRequest(seed), ref)
    assert (
        absent["status"] == "graph_unavailable"
        and absent["enrichment"]["querySize"] == 1
    )
    partial = analyze(
        NetworkRequest(seed, NetworkParameters(0.15, 1e-12, 1)), ref, graph
    )
    assert partial["status"] == "not_converged"
    assert all(row["rank"] is None for row in partial["pathways"])
    isolated = analyze(NetworkRequest((MutationEvidence("2", "D"),)), ref, graph)
    assert isolated["status"] == "no_connected_signal" and isolated[
        "propagatedScores"
    ] == {"D": 1.0}
    with pytest.raises(ValueError, match="outside supplied universe"):
        analyze(NetworkRequest(seed, universe=("B", "C")), ref, graph)


def test_alias_ambiguity_edge_deduplication_and_confidence():
    aliases = io.StringIO(
        "#string_protein_id\talias\tsource\n9606.P1\tHGNC:1\tEnsembl_HGNC_HGNC_ID\n"
        "9606.P2\tB\tEnsembl_HGNC_symbol\n9606.P3\tA\tEnsembl_HGNC_symbol\n"
        "9606.P3\tB\tEnsembl_HGNC_symbol\n9606.P4\tA\tother\n"
    )
    hgnc = io.StringIO(
        "hgnc_id\tsymbol\tstatus\nHGNC:1\tA\tApproved\nHGNC:2\tB\tApproved\n"
    )
    mapping, audit = protein_mapping(aliases, hgnc)
    assert mapping == (
        ("9606.P1", "A", "HGNC ID"),
        ("9606.P2", "B", "approved HGNC symbol"),
    )
    assert audit["ambiguousProteins"] == audit["unmappedProteins"] == 1
    lines = io.StringIO(
        "protein1 protein2 combined_score\n9606.P1 9606.P2 700\n9606.P2 9606.P1 900\n"
        "9606.P1 9606.P1 600\n9606.P4 9606.P1 900\n9606.P1 9606.P2 100\n"
    )
    source, target, scores = read_edges(lines, {"9606.P1": 0, "9606.P2": 1}, audit)
    assert np.frombuffer(source, dtype=np.int32).tolist() == [0]
    assert np.frombuffer(target, dtype=np.int32).tolist() == [1]
    assert np.frombuffer(scores, dtype=np.uint16).tolist() == [900]
    assert all(
        audit[k] == 1
        for k in (
            "duplicateGeneLinkRows",
            "selfLoopRows",
            "unmappedLinkRows",
            "belowConfidenceFloor",
        )
    )


def test_pins_and_immutable_cache(tmp_path, monkeypatch):
    data = {
        "alias.gz": gzip.compress(
            b"#string_protein_id\talias\tsource\n9606.X\tA\tEnsembl_HGNC_symbol\n9606.Y\tB\tEnsembl_HGNC_symbol\n"
        ),
        "links.gz": gzip.compress(
            b"protein1 protein2 combined_score\n9606.X 9606.Y 800\n"
        ),
        "hgnc.tsv": b"hgnc_id\tsymbol\tstatus\nHGNC:1\tA\tApproved\nHGNC:2\tB\tApproved\n",
    }
    pins = {}
    for name, content in data.items():
        (tmp_path / name).write_bytes(content)
        pins[name] = {"name": name, "sha256": hashlib.sha256(content).hexdigest()}
    manifest = tmp_path / "manifest.json"
    manifest.write_text(
        json.dumps({"files": {"aliases": pins["alias.gz"], "links": pins["links.gz"]}})
    )
    monkeypatch.setattr(string_graph, "MANIFEST", manifest)
    monkeypatch.setattr(string_graph, "PINS", {"hgnc.tsv": pins["hgnc.tsv"]})
    graph = string_graph.load_graph(tmp_path)
    assert graph is string_graph.load_graph(tmp_path)
    with pytest.raises(ValueError):
        graph.adjacency().data[0] = 0.1
    assert string_graph.load_graph(tmp_path, 900).adjacency().nnz == 0
    assert string_graph.load_graph(
        tmp_path, weighted=False
    ).adjacency().data.tolist() == [1.0, 1.0]
    (tmp_path / "links.gz").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="Checksum mismatch"):
        string_graph.load_graph(tmp_path)
