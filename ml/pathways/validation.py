"""Independent checks of the pinned seven-gene Reactome demonstration."""

import csv
import json
import zipfile
from math import comb

import numpy as np
from scipy.stats import binomtest, fisher_exact
from statsmodels.stats.multitest import multipletests

from .cli import canonical
from .engine import analyze
from .references import DATA, load

PANELS = {
    "demo": ("BRCA1 BRCA2 RAD51 PALB2 BARD1 RAD51C RAD51D", "R-HSA-73894"),
    "NER": ("XPC XPA DDB1 DDB2 ERCC1 ERCC4 ERCC5", "R-HSA-5696398"),
    "glycolysis": ("HK1 GPI PFKM ALDOA GAPDH PGK1 ENO1", "R-HSA-70171"),
    "complement": ("C1QA C1QB C1QC C1R C1S C2 C3", "R-HSA-166658"),
    "mixed A": ("ALB KRT14 RHO HBB CYP3A4 INS PAX6", "R-HSA-73894"),
    "mixed B": ("APOE COL1A1 CFTR GRIN1 TTR TYR GPI", "R-HSA-73894"),
}
SEED, DRAWS, SIZE = 42, 10000, 7


def check_sources(ref):
    with (DATA / "hgnc.tsv").open(encoding="utf8", newline="") as fh:
        approved = {
            r["symbol"]: r["hgnc_id"]
            for r in csv.DictReader(fh, delimiter="\t")
            if r["status"] == "Approved"
        }
    assert approved.keys() == ref.approved
    with zipfile.ZipFile(DATA / "reactome.zip") as z:
        rows = z.read("ReactomePathways.gmt").decode().splitlines()
    assert len(rows) == len(ref.pathways)
    for line in rows:
        name, key, *symbols = line.split("\t")
        assert ref.pathways[key] == (name, {s for s in symbols if s in approved})
    return {s: approved[s] for s in PANELS["demo"][0].split()}


def tail(N, K, k):
    return sum(comb(K, i) * comb(N - K, SIZE - i) for i in range(k, SIZE + 1)) / comb(
        N, SIZE
    )


def check_stats(result):
    rows = result["pathways"]
    N = result["backgroundSize"]
    exact = []
    fisher = []
    for r in rows:
        K, k = r["pathwaySize"], r["overlap"]
        exact.append(tail(N, K, k))
        fisher.append(
            fisher_exact(
                [[k, SIZE - k], [K - k, N - K - SIZE + k]], alternative="greater"
            ).pvalue
        )
    p = np.array([r["pValue"] for r in rows])
    q = np.array([r["qValue"] for r in rows])
    independent = multipletests(exact, method="fdr_bh")[1]
    for a, b in [(p, exact), (p, fisher), (q, independent)]:
        np.testing.assert_allclose(a, b, atol=0, rtol=1e-10)
    return {
        "exactMax": float(max(abs(p - exact))),
        "fisherMax": float(max(abs(p - fisher))),
        "bhMax": float(max(abs(q - independent))),
    }


def null_experiment(ref, genes, ids):
    # Cache the possible exact tails by set size. Count rejections via BH step-up.
    idx = {g: i for i, g in enumerate(genes)}
    membership = np.zeros((len(genes), len(ids)), dtype=np.uint8)
    for j, key in enumerate(ids):
        membership[[idx[g] for g in ref.pathways[key][1]], j] = 1
    tails = np.array(
        [
            [tail(len(genes), int(K), i) for i in range(SIZE + 1)]
            for K in membership.sum(axis=0)
        ]
    )
    rng = np.random.default_rng(SEED)
    ranks = np.arange(1, len(ids) + 1)
    counts = []
    for trial in range(DRAWS):
        draw = rng.choice(len(genes), SIZE, replace=False)
        overlap = membership[draw].sum(axis=0)
        p = tails[ranks - 1, overlap]
        passing = np.flatnonzero(np.sort(p) <= 0.05 * ranks / len(ids))
        count = int(passing[-1] + 1) if passing.size else 0
        if trial < 10 or (count and not any(counts)):
            result = analyze([genes[i] for i in draw], ref)
            actual = {r["pathwayId"]: r["pValue"] for r in result["pathways"]}
            np.testing.assert_allclose(
                [actual[key] for key in ids], p, rtol=1e-10, atol=0
            )
            assert count == sum(r["qValue"] <= 0.05 for r in result["pathways"])
        counts.append(count)
    hits = sum(c > 0 for c in counts)
    interval = binomtest(hits, DRAWS).proportion_ci(method="exact")
    return {
        "seed": SEED,
        "trials": DRAWS,
        "any": hits,
        "total": sum(counts),
        "max": max(counts),
        "ci95": [float(interval.low), float(interval.high)],
    }


def run():
    ref = load()
    genes = sorted(set().union(*(g for _, g in ref.pathways.values())))
    out = {"hgnc": check_sources(ref), "controls": {}}
    for name, (query, target) in PANELS.items():
        result = analyze(query.split(), ref)
        assert result["querySize"] == SIZE and not result["unmappedGenes"]
        rows = result["pathways"]
        hits = [r for r in rows if r["qValue"] <= 0.05]
        out["controls"][name] = {
            "genes": query,
            "hits": len(hits),
            "target": next(r for r in rows if r["pathwayId"] == target),
            "top": rows[0],
        }
        if name != "demo":
            continue
        out["stats"] = check_stats(result)
        out["sources"] = result["sources"]
        out["backgroundSHA256"] = result["backgroundSHA256"]
        out["demoHits"] = hits
        ids = sorted(r["pathwayId"] for r in rows)
        for label, keys in [
            ("tested", ids),
            ("significant", [r["pathwayId"] for r in hits]),
        ]:
            out[label] = [len(keys), len({frozenset(ref.pathways[k][1]) for k in keys})]
        export = canonical(result, "phase2-validation")
        assert [r["pathwayId"] for r in export["pathways"]] == [
            r["pathwayId"] for r in hits
        ]
        assert all(
            r["disruptionScore"] is None
            and not r["mutationContributions"]
            and not r["propagatedNetworkScores"]
            and r["uncertainty"] is None
            for r in export["pathways"]
        )
        extra = query.split() + ["MYH7"]
        for universe in (None, genes + ["MYH7"]):
            probe = analyze(extra, ref, universe)
            assert probe["unmappedGenes"] == ["MYH7"]
            assert probe["querySize"] == SIZE + int(universe is not None)
            assert probe["backgroundSize"] == len(genes) + int(universe is not None)
        out["null"] = null_experiment(ref, genes, ids)
    return out


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, allow_nan=False))
