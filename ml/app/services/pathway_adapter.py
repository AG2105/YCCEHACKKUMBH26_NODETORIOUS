"""Deterministic research baseline: unit mutation seeds, personalized PageRank.

Unit seeds encode presence, never biological severity. Gene seeds are mutation
counts; PageRank normalizes total seed mass. Each pathway score is the sum of
member-node PageRank mass. Per-mutation contribution uses PageRank linearity.
Only the submitted bounded network is analysed; this is not genome-wide inference.
"""
import math

import networkx as nx

from app.engines.pathways.propagation import propagate
from app.services.contract_validation import validate


def analyze(payload):
    # HTTP sidecar boundary keeps the frozen ProfileAnalysisRequest unchanged.
    if set(payload) != {"request", "network"}:
        raise ValueError("Expected request and network")
    request, network = payload["request"], payload["network"]
    validate("ProfileAnalysisRequest", request)
    if not isinstance(network,dict) or set(network) != {"nodes", "edges", "pathways", "version", "sourceReferences"}:
        raise ValueError("Invalid network envelope")
    nodes = network["nodes"]
    if not isinstance(nodes,list) or not nodes or any(not isinstance(n,str) for n in nodes) or len(nodes) > 500 or len(set(nodes)) != len(nodes) or any(not isinstance(n, str) or not n for n in nodes):
        raise ValueError("Require 1..500 unique gene symbols")
    if not isinstance(network["edges"],list) or not isinstance(network["pathways"],list) or len(network["edges"]) > 20000 or len(network["pathways"]) > 500:
        raise ValueError("Network too large")
    graph = nx.Graph()
    graph.add_nodes_from(nodes)
    for edge in network["edges"]:
        if not isinstance(edge,dict) or set(edge) != {"source", "target", "weight"}:
            raise ValueError("Invalid edge")
        a, b, weight = edge["source"], edge["target"], edge["weight"]
        if a not in graph or b not in graph or a == b or graph.has_edge(a, b) or isinstance(weight, bool) or not isinstance(weight, (int, float)) or not math.isfinite(weight) or not 0 < weight <= 1:
            raise ValueError("Invalid network endpoint or weight")
        graph.add_edge(a, b, weight=weight)
    mutations = request["profile"]["mutations"]
    mapped = [m for m in mutations if m["gene"] in graph]
    if not mapped or len(mapped) > 50000:
        raise ValueError("No mapped mutations or too many records")
    seeds = {}
    for mutation in mapped:
        seeds[mutation["gene"]] = seeds.get(mutation["gene"], 0) + 1
    scores = propagate(graph, seeds)
    by_gene = {gene: propagate(graph, {gene: 1.0}) for gene in seeds}
    pathways, seen = [], set()
    for pathway in network["pathways"]:
        if not isinstance(pathway,dict) or set(pathway) != {"pathwayId", "name", "genes"} or not isinstance(pathway["pathwayId"],str) or not pathway["pathwayId"].startswith("R-HSA-") or pathway["pathwayId"] in seen:
            raise ValueError("Require unique Reactome stable IDs")
        seen.add(pathway["pathwayId"])
        if not isinstance(pathway["genes"],list) or any(not isinstance(g,str) for g in pathway["genes"]):
            raise ValueError("Invalid pathway members")
        members = set(pathway["genes"])
        if not members or not members <= set(nodes):
            raise ValueError("Pathway members must reference network genes")
        pathways.append({
            "pathwayId": pathway["pathwayId"], "name": pathway["name"],
            "disruptionScore": sum(scores[g] for g in members),
            "metricDefinition": "Unit-mutation personalized PageRank mass in pathway; restart=0.15; uncalibrated research score",
            "affectedGenes": sorted(members & set(seeds)),
            "mutationContributions": [{"mutationId": m["mutationId"], "value": sum(by_gene[m["gene"]][g] for g in members) / len(mapped)} for m in mapped],
            "propagatedNetworkScores": [{"nodeId": g, "score": scores[g]} for g in sorted(members)],
            "uncertainty": None,
        })
    if not pathways:
        raise ValueError("No pathway mappings")
    result = {"schemaVersion": "1.0.0", "analysisId": request["analysisId"],
              "pathways": pathways, "graphVersion": network["version"],
              "sourceReferences": network["sourceReferences"],
              "warnings": [{"code": "REDUCED_NETWORK", "message": f"Bounded network: {len(nodes)} genes; {len(mapped)}/{len(mutations)} mutations mapped. Unit seeds are not biological severity; no clinical calibration."}]}
    validate("PathwayResult", result)
    return result
