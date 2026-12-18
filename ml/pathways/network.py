"""Experimental pathway prioritization by sparse, provenance-aware diffusion."""

import math
from collections import defaultdict
from dataclasses import asdict, dataclass

import numpy as np
from scipy.sparse import csr_array

from . import engine
from .references import Reference
from .string_graph import Graph

VERSION = "0.1.0"


@dataclass(frozen=True)
class MutationEvidence:
    mutation_id: str
    gene: str | None
    consequence: str | None = None


@dataclass(frozen=True)
class NetworkParameters:
    restart: float = 0.35
    tolerance: float = 1e-9
    max_iterations: int = 200

    def __post_init__(self):
        if (
            not 0 < self.restart <= 1
            or not math.isfinite(self.tolerance)
            or self.tolerance <= 0
        ):
            raise ValueError("Expected restart in (0, 1] and positive finite tolerance")
        if type(self.max_iterations) is not int or self.max_iterations < 1:
            raise ValueError("Expected a positive integer maximum iteration count")


@dataclass(frozen=True)
class NetworkRequest:
    mutations: tuple[MutationEvidence, ...]
    parameters: NetworkParameters = NetworkParameters()
    universe: tuple[str, ...] | None = None
    attribution_genes: tuple[str, ...] = ()


class Walk:
    def __init__(self, graph):
        self.adjacency = graph.adjacency()
        strength = np.asarray(self.adjacency.sum(axis=1))
        self.isolated = strength == 0
        self.inverse = np.divide(
            1, strength, out=np.zeros_like(strength), where=~self.isolated
        )

    def apply(self, values, *, adjoint=False):
        if adjoint:
            return self.inverse * (self.adjacency @ values) + self.isolated * values
        return self.adjacency @ (self.inverse * values) + self.isolated * values

    def solve(self, seed, parameters, *, adjoint=False):
        if (
            seed.shape != self.inverse.shape
            or not np.isfinite(seed).all()
            or (seed < 0).any()
        ):
            raise ValueError("Expected a finite nonnegative seed for each graph node")
        if not seed.any():
            return seed.copy(), {"iterations": 0, "errorBound": 0.0, "converged": True}
        alpha = parameters.restart
        state = seed
        # The forward walk contracts in L1 and its adjoint in the infinity norm.
        for iteration in range(1, parameters.max_iterations + 1):
            updated = alpha * seed + (1 - alpha) * self.apply(state, adjoint=adjoint)
            delta = np.abs(updated - state)
            bound = float(
                (delta.max() if adjoint else delta.sum()) * (1 - alpha) / alpha
            )
            state = updated
            if bound <= parameters.tolerance:
                break
        return state, {
            "iterations": iteration,
            "errorBound": bound,
            "converged": bound <= parameters.tolerance,
        }


class PathwayIndex:
    def __init__(self, reference, genes):
        self.rows = tuple(
            (key, name, tuple(sorted(members)))
            for key, (name, members) in sorted(reference.pathways.items())
        )
        self.gene_index = {gene: index for index, gene in enumerate(genes)}
        pairs = [
            (row, self.gene_index[gene])
            for row, (_, _, members) in enumerate(self.rows)
            for gene in members
            if gene in self.gene_index
        ]
        positions = np.asarray(pairs, dtype=np.int32).reshape((-1, 2))
        self.membership = csr_array(
            (np.ones(len(pairs)), (positions[:, 0], positions[:, 1])),
            shape=(len(self.rows), len(genes)),
        )
        self.sizes = np.array([len(members) for _, _, members in self.rows])
        self.coverage = np.diff(self.membership.indptr)

    def aggregate(self, scores, background, off_graph):
        outside = (
            np.array(
                [
                    sum(
                        off_graph.get(gene, 0.0)
                        for gene in members
                        if gene not in self.gene_index
                    )
                    for _, _, members in self.rows
                ]
            )
            if off_graph
            else 0.0
        )
        mass = self.membership @ scores + outside
        expected = self.membership @ background
        denominator = np.maximum(self.sizes, 1)
        return {
            "mass": mass,
            "mean": mass / denominator,
            "excessMean": (mass - expected) / denominator,
            "expectedMass": expected,
        }


def collect_evidence(mutations, approved):
    by_gene = defaultdict(dict)
    missing, unknown, duplicate = set(), set(), set()
    for mutation in mutations:
        if not mutation.mutation_id or not isinstance(mutation.mutation_id, str):
            raise ValueError("Each mutation annotation requires an identifier")
        if not mutation.gene:
            missing.add(mutation.mutation_id)
        elif mutation.gene not in approved:
            unknown.add(mutation.gene)
        else:
            annotations = by_gene[mutation.gene].setdefault(mutation.mutation_id, set())
            if annotations:
                duplicate.add((mutation.gene, mutation.mutation_id))
            annotations.add(mutation.consequence or "unknown")
    evidence = {
        gene: [
            {"mutationId": key, "consequences": sorted(labels)}
            for key, labels in sorted(group.items())
        ]
        for gene, group in sorted(by_gene.items())
    }
    return evidence, {
        "missingAnnotationMutationIds": sorted(missing),
        "unknownSymbols": sorted(unknown),
        "duplicateGeneMutationPairs": [list(pair) for pair in sorted(duplicate)],
    }


def propagate(walk, index, genes, parameters):
    seed = np.zeros(len(index.gene_index))
    for gene in genes & index.gene_index.keys():
        seed[index.gene_index[gene]] = 1 / len(genes)
    outside = {gene: 1 / len(genes) for gene in sorted(genes - index.gene_index.keys())}
    scores, convergence = walk.solve(seed, parameters)
    background_seed = np.full_like(seed, seed.sum() / max(1, len(seed)))
    background, background_convergence = walk.solve(background_seed, parameters)
    return seed, outside, scores, background, convergence, background_convergence


def attribution(request, walk, index, seed, outside, scores):
    if len(request.attribution_genes) > 20:
        raise ValueError("Request at most 20 explicit attribution targets")
    requested = request.attribution_genes or tuple(
        gene
        for gene, i in sorted(
            index.gene_index.items(), key=lambda item: (-scores[item[1]], item[0])
        )[:10]
        if scores[i] > 0
    )
    output = {}
    sources = list(np.flatnonzero(seed))
    names = tuple(index.gene_index)
    for gene in dict.fromkeys(requested):
        if gene in outside:
            output[gene] = {
                "status": "off_graph",
                "sources": [{"gene": gene, "score": outside[gene]}],
            }
        elif gene in index.gene_index:
            target = np.zeros_like(seed)
            target[index.gene_index[gene]] = 1.0
            column, info = walk.solve(target, request.parameters, adjoint=True)
            contributions = [
                (names[i], float(seed[i] * column[i])) for i in sources if column[i] > 0
            ]
            contributions.sort(key=lambda entry: (-entry[1], entry[0]))
            output[gene] = {
                "status": "ok" if info["converged"] else "not_converged",
                "convergence": info,
                "sources": [
                    {"gene": name, "score": value} for name, value in contributions[:10]
                ],
                "otherSourceScore": sum(value for _, value in contributions[10:]),
            }
        else:
            output[gene] = {"status": "not_in_network", "sources": []}
    return output


def _enrichment(genes, reference, universe):
    annotated = set().union(*(members for _, members in reference.pathways.values()))
    if universe is not None:
        background, _ = engine.validate(list(universe), reference.approved, "universe")
        if genes - background:
            raise ValueError("Approved mutation genes outside supplied universe")
    else:
        background = annotated
    if not genes & annotated or not 0 < len(genes & background) < len(background):
        return None
    if not any(
        0 < len(members & background) < len(background)
        for _, members in reference.pathways.values()
    ):
        return None
    return engine.analyze(
        sorted(genes), reference, list(universe) if universe is not None else None
    )


def analyze(request: NetworkRequest, reference: Reference, graph: Graph | None = None):
    """Return separate, versioned network and unchanged enrichment outputs."""
    evidence, diagnostics = collect_evidence(request.mutations, reference.approved)
    genes = set(evidence)
    enrichment = _enrichment(genes, reference, request.universe)
    statistics = (
        {row["pathwayId"]: row for row in enrichment["pathways"]} if enrichment else {}
    )
    warnings = []
    if diagnostics["unknownSymbols"] or diagnostics["missingAnnotationMutationIds"]:
        warnings.append(
            "Some mutations lacked approved HGNC annotations and were excluded from gene scoring."
        )
    if enrichment is None:
        warnings.append(
            "Existing ORA was not applicable to the eligible mutation set and background."
        )
    if graph is not None and set(graph.genes) - reference.approved:
        raise ValueError(
            "Graph contains genes outside the supplied approved HGNC snapshot"
        )
    if graph is not None and dict(graph.provenance).get("scope") == "panel":
        warnings.append(
            "The STRING graph is restricted to the assay panel and development controls."
        )
    index = PathwayIndex(reference, graph.genes if graph is not None else ())
    scores, outside, source_attribution = {}, {}, {}
    convergence = None
    arrays = None
    status = "graph_unavailable" if graph is None else "no_signal"
    if graph is None:
        warnings.append("Load the pinned STRING graph to compute network scores.")
    elif genes:
        walk = Walk(graph)
        seed, outside, values, background, patient, null = propagate(
            walk, index, genes, request.parameters
        )
        convergence = {"patient": patient, "uniformNetworkSeed": null}
        status = "ok" if patient["converged"] and null["converged"] else "not_converged"
        if status == "not_converged":
            warnings.append(
                "The walk did not meet tolerance. Approximate scores are provided without ranks."
            )
        if outside or any(
            walk.isolated[index.gene_index[g]] for g in genes if g in index.gene_index
        ):
            warnings.append(
                "Off-graph or isolated mutation genes retain their own mass and cannot spread it."
            )
        if not any(values[i] > 0 and not walk.isolated[i] for i in range(len(values))):
            status = "no_connected_signal" if status == "ok" else status
        arrays = index.aggregate(values, background, outside)
        scores = {
            gene: float(values[i])
            for gene, i in index.gene_index.items()
            if values[i] > 0
        } | outside
        source_attribution = attribution(request, walk, index, seed, outside, values)
    rows = []
    for i, (key, name, members) in enumerate(index.rows):
        stat = statistics.get(key)
        affected = sorted(
            (g for g in members if g in scores), key=lambda g: (-scores[g], g)
        )[:10]
        rows.append(
            {
                "pathwayId": key,
                "name": name,
                "size": len(members),
                "networkMemberCount": int(index.coverage[i]),
                "directOverlap": sorted(genes.intersection(members)),
                "enrichment": stat,
                "rank": None,
                "network": {kind: float(values[i]) for kind, values in arrays.items()}
                if arrays is not None
                else None,
                "rankedGenes": [
                    {"gene": g, "score": scores[g], "direct": g in genes}
                    for g in affected
                ],
            }
        )
    if status == "ok":
        rows.sort(
            key=lambda row: (
                not row["size"],
                -row["network"]["excessMean"],
                row["pathwayId"],
            )
        )
        for i, row in enumerate(rows, 1):
            if row["size"]:
                row["rank"] = i
    return {
        "version": VERSION,
        "status": status,
        "parameters": asdict(request.parameters),
        "graph": (
            {
                **dict(graph.provenance),
                "confidence": graph.confidence,
                "weighted": graph.weighted,
                "audit": dict(graph.audit),
            }
            if graph is not None
            else None
        ),
        "referenceSources": reference.sources,
        "warnings": warnings,
        "convergence": convergence,
        "geneEvidence": {
            gene: {"binaryScore": 1, "mutations": seen}
            for gene, seen in evidence.items()
        },
        "diagnostics": {
            **diagnostics,
            "offGraphGenes": list(outside),
            "offGraphMass": sum(outside.values()),
            "propagatedMass": sum(scores.values()),
        },
        "propagatedScores": scores,
        "attributions": source_attribution,
        "enrichment": enrichment,
        "pathways": rows,
    }
