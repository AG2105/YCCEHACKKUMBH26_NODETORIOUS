"""Reproducible pathway controls, ablations, robustness and public-profile replay."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import rankdata, spearmanr

from ml.prediction import dataset

from .network import NetworkParameters, PathwayIndex, Walk, _enrichment
from .references import load
from .string_graph import load_graph

SEED = 278061
CONTROLS = {
    "HR": ("BRCA1 BRCA2 RAD51 PALB2 BARD1 RAD51C RAD51D", "R-HSA-5685942"),
    "NER": ("XPC XPA DDB1 DDB2 ERCC1 ERCC4 ERCC5", "R-HSA-5696398"),
    "Cell cycle": ("CDC20 CDK1 CCNB1 PLK1 BUB1B AURKB MAD2L1", "R-HSA-1640170"),
    "Glycolysis": ("HK1 GPI PFKM ALDOA GAPDH PGK1 ENO1", "R-HSA-70171"),
}
DRIVERS = {"TP53": "R-HSA-69620", "PIK3CA": "R-HSA-2219528"}
RARE_HR = (
    "BARD1",
    "PALB2",
    "RAD51C",
    "RAD51D",
    "BRIP1",
    "FANCA",
    "NBN",
    "RAD50",
    "MRE11",
)


def rho(a, b):
    if len(a) < 2 or np.ptp(a) == 0 or np.ptp(b) == 0:
        return None
    return float(spearmanr(a, b).statistic)


class Evaluation:
    def __init__(self, reference, graph, restart=0.35):
        self.params = NetworkParameters(restart)
        self.index = PathwayIndex(reference, graph.genes)
        self.walk = Walk(graph)
        self.degrees = np.diff(self.walk.adjacency.indptr)
        self.path_degrees = (self.index.membership @ self.degrees) / np.maximum(
            1, self.index.coverage
        )
        # The null is identical for a graph and a restart, up to patient on-graph seed mass.
        unit = np.full(len(graph.genes), 1 / len(graph.genes))
        self.null, info = self.walk.solve(unit, self.params)
        if not info["converged"]:
            raise ValueError("Uniform network null did not converge")

    def score(self, genes):
        index = self.index.gene_index
        direct = np.zeros(len(index))
        for gene in genes & index.keys():
            direct[index[gene]] = 1 / len(genes)
        outside = {gene: 1 / len(genes) for gene in genes - index.keys()}
        x, info = self.walk.solve(direct, self.params)
        if not info["converged"]:
            raise ValueError("Patient walk did not converge")
        scores = self.index.aggregate(x, direct.sum() * self.null, outside)
        # Count connectivity bias among reached nodes and pathway sizes on eligible sets.
        reachable = x > 0
        scores["nodeHubRho"] = rho(x[reachable], self.degrees[reachable])
        return scores


def ranks(scores, eligible):
    output = np.full(len(scores), np.nan)
    output[eligible] = rankdata(-scores[eligible], method="average")
    return output


def compare(genes, target, reference, contexts, universe=None, *, sensitivity=False):
    graph = contexts["weighted700"]
    ids = [key for key, _, _ in graph.index.rows]
    target_idx = ids.index(target)
    ora = _enrichment(genes, reference, universe)
    by_id = {row["pathwayId"]: row for row in ora["pathways"]} if ora else {}
    eligible = np.array([key in by_id for key in ids]) if ora else graph.index.sizes > 0
    count = np.array(
        [len(genes.intersection(members)) for _, _, members in graph.index.rows]
    )
    pscore = np.array([-by_id[key]["pValue"] if key in by_id else 0.0 for key in ids])
    base = graph.score(genes)
    unweighted = contexts["unweighted700"].score(genes)
    methods = {
        "ORA": pscore,
        "directBurden": count,
        "unweightedRWR": unweighted["excessMean"],
        "weightedRWR": base["excessMean"],
        "weightedRawMass": base["mass"],
        "weightedMean": base["mean"],
    }
    results = {}
    for name, values in methods.items():
        ranking = ranks(values, eligible)
        results[name] = {
            "targetRank": float(ranking[target_idx]) if eligible[target_idx] else None,
            "sizeRho": rho(values[eligible], graph.index.sizes[eligible]),
            "connectivityRho": rho(values[eligible], graph.path_degrees[eligible]),
        }
    robustness = {}
    if sensitivity:
        original = ranks(base["excessMean"], eligible)
        # Tie-inclusive sets avoid arbitrary zero-score pathway promotions.
        top = set(np.flatnonzero(original <= 50))
        for name, ctx in contexts.items():
            other = ranks(ctx.score(genes)["excessMean"], eligible)
            alternative = set(np.flatnonzero(other <= 50))
            robustness[name] = {
                "targetRank": float(other[target_idx])
                if eligible[target_idx]
                else None,
                "spearman": rho(original[eligible], other[eligible]),
                "top50Jaccard": len(top & alternative) / len(top | alternative)
                if top | alternative
                else None,
            }
    return {
        "genes": sorted(genes),
        "target": target,
        "targetDirectOverlap": int(count[target_idx]),
        "targetNetworkCoverage": int(graph.index.coverage[target_idx]),
        "eligiblePathways": int(eligible.sum()),
        "targetORAQ": by_id.get(target, {}).get("qValue"),
        "oraDiscoveries": sum(row["qValue"] <= 0.05 for row in by_id.values()),
        "nodeHubRho": {
            "weighted": base["nodeHubRho"],
            "unweighted": unweighted["nodeHubRho"],
        },
        "targetWeightedExcessMean": float(base["excessMean"][target_idx]),
        "methods": results,
        "sensitivity": robustness,
    }


def read_metabric():
    raw_panel = (dataset.DATA / "panel.json").read_bytes()
    dataset.verify("panel.json", raw_panel)
    dataset.verify(
        "data_mutations.txt", (dataset.DATA / "data_mutations.txt").read_bytes()
    )
    panel = set(dataset.panel(raw_panel))
    profiles = defaultdict(set)
    with (dataset.DATA / "data_mutations.txt").open(
        encoding="utf8", newline=""
    ) as stream:
        sequenced = stream.readline().removeprefix("#Sequenced_Samples:").split()
        for row in csv.DictReader(stream, delimiter="\t"):
            if (
                row["Variant_Classification"] in dataset.INCLUDED
                and row["Hugo_Symbol"] in panel
            ):
                profiles[row["Tumor_Sample_Barcode"]].add(row["Hugo_Symbol"])
    return profiles, set(sequenced), panel


def matched_random(reference, contexts, rng, draws):
    ctx = contexts["weighted700"]
    degrees = {
        gene: int(ctx.degrees[index]) for gene, index in ctx.index.gene_index.items()
    }
    annotated = set().union(*(members for _, members in reference.pathways.values()))
    bins = defaultdict(list)
    for gene in sorted(annotated & degrees.keys()):
        bins[degrees[gene].bit_length()].append(gene)
    results = {}
    for name, (raw, target) in CONTROLS.items():
        panel = set(raw.split())
        if panel - degrees.keys():
            results[name] = {
                "status": "BLOCKED",
                "missingFromGraph": sorted(panel - degrees.keys()),
            }
            continue
        needs = Counter(degrees[g].bit_length() for g in panel)
        pools = {k: sorted(set(bins[k]) - panel) for k in needs}
        if any(len(pools[k]) < n for k, n in needs.items()):
            results[name] = {
                "status": "BLOCKED",
                "reason": "Insufficient degree-bin matches",
            }
            continue
        samples = []
        for _ in range(draws):
            genes = set().union(
                *(
                    rng.choice(pools[k], n, replace=False).tolist()
                    for k, n in sorted(needs.items())
                )
            )
            samples.append(compare(genes, target, reference, contexts))
        results[name] = {
            "draws": draws,
            "matchedByLog2DegreeBins": dict(needs),
            "meanSeedDegree": float(np.mean([degrees[g] for g in panel])),
            "meanControlDegree": float(
                np.mean([degrees[g] for row in samples for g in row["genes"]])
            ),
            "drawsWithAnyORAQBelow005": sum(
                row["oraDiscoveries"] > 0 for row in samples
            ),
            "targetInTop100": {
                m: sum(row["methods"][m]["targetRank"] <= 100 for row in samples)
                for m in samples[0]["methods"]
            },
            "samples": samples,
        }
    return results


def run(scope, draws):
    ref = load()
    graphs = {
        confidence: load_graph(confidence=confidence, scope=scope)
        for confidence in (400, 700, 900)
    }
    contexts = {f"weighted{k}": Evaluation(ref, graph) for k, graph in graphs.items()}
    contexts["unweighted700"] = Evaluation(ref, load_graph(weighted=False, scope=scope))
    contexts["weighted700_restart015"] = Evaluation(ref, graphs[700], 0.15)
    contexts["weighted700_restart060"] = Evaluation(ref, graphs[700], 0.60)
    positive = {
        name: compare(set(genes.split()), target, ref, contexts, sensitivity=True)
        for name, (genes, target) in CONTROLS.items()
    }
    rng = np.random.default_rng(SEED)
    negative = matched_random(ref, contexts, rng, draws)
    try:
        profiles, sequenced, panel = read_metabric()
    except (OSError, ValueError) as error:
        real = rare = {"status": "BLOCKED", "reason": str(error)}
    else:
        prevalence = Counter(
            g
            for sample, symbols in profiles.items()
            if sample in sequenced
            for g in symbols
        )
        rare_genes = {
            gene
            for gene in RARE_HR
            if gene in panel and 0 < prevalence[gene] / len(sequenced) <= 0.01
        }
        rare = {
            "sequencedSamples": len(sequenced),
            "maxObservedPrevalence": 0.01,
            "panelCandidates": {
                gene: prevalence[gene] for gene in RARE_HR if gene in panel
            },
            "unassayedCandidates": sorted(set(RARE_HR) - panel),
        }
        if rare_genes:
            rare["evaluation"] = compare(
                rare_genes, CONTROLS["HR"][1], ref, contexts, sensitivity=True
            )
        real = {
            "mutationSHA256": dataset.HASHES["data_mutations.txt"],
            "panelSHA256": dataset.HASHES["panel.json"],
            "groups": {},
        }
        for driver, target in DRIVERS.items():
            other = next(gene for gene in DRIVERS if gene != driver)
            cohort = sorted(
                s
                for s, genes in profiles.items()
                if s in sequenced
                and driver in genes
                and other not in genes
                and len(genes) >= 3
            )
            cases = rng.choice(cohort, min(12, len(cohort)), replace=False).tolist()
            real["groups"][driver] = {
                "eligibleSamples": len(cohort),
                "samples": [
                    {
                        "sampleId": s,
                        "observed": compare(
                            profiles[s],
                            target,
                            ref,
                            contexts,
                            tuple(sorted(panel & ref.approved)),
                        ),
                        "driverMasked": compare(
                            profiles[s] - {driver},
                            target,
                            ref,
                            contexts,
                            tuple(sorted(panel & ref.approved)),
                        ),
                    }
                    for s in sorted(cases)
                ],
            }
    return {
        "seed": SEED,
        "controls": positive,
        "degreeMatchedNull": negative,
        "rareHR": rare,
        "metabric": real,
        "graphs": {
            k: {"genes": len(v.genes), **dict(v.audit), **dict(v.provenance)}
            for k, v in graphs.items()
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--scope", choices=("full", "panel"), default="full")
    parser.add_argument("--draws", type=int, default=24)
    args = parser.parse_args()
    if args.draws < 1:
        parser.error("--draws must be positive")
    result = run(args.scope, args.draws)
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write("\n")
