import numpy as np

from .cosmic_loader import load
from .decomposition import ACTIVE, cosine, fit
from .sbs96 import LABELS

POOL = ["SBS1", "SBS2", "SBS3", "SBS4", "SBS5", "SBS7a", "SBS13", "SBS18"]


def identification(truth, estimate):
    actual, called = truth > 0, estimate >= ACTIVE
    tp = int((actual & called).sum())
    n, m = int(actual.sum()), int(called.sum())
    return {"precision": tp/m if m else 0., "recall": tp/n, "f1": 2*tp/(n+m),
                "falsePositiveExposure": float(estimate[~actual].sum()),
                "exactSet": bool(np.array_equal(actual, called)), "activeCount": m,
                "topHit": bool(actual[estimate.argmax()] and estimate.max() > 0)}


def summarize(rows):
    scores = [row["cosine"] for row in rows]
    means = {key: float(np.mean([r["identification"][key] for r in rows]))
             for key in rows[0]["identification"]}
    return {"samples": len(rows), "identification": means, "mean": float(np.mean(scores)), "median": float(np.median(scores)),
                "minimum": min(scores), "percentAtLeast090": 100*sum(s >= .9 for s in scores)/len(rows),
                "meanMAE": float(np.mean([row["mae"] for row in rows])),
                "meanReconstructionCosine": float(np.mean([row["reconstruction"] for row in rows]))}


def benchmark(seed=42, build="GRCh38", *, sparse=False, select=False):
    reference = load(build)
    ids, matrix, metadata = reference
    rng = np.random.default_rng(seed)
    pool = [ids.index(s) for s in POOL]
    samples, groups = [], []
    for n in (100, 1000, 10000):
        for k in (1, 3, 5):
            group = []
            for _ in range(20):
                truth = np.zeros(len(ids))
                truth[rng.choice(pool, k, replace=False)] = rng.dirichlet(np.ones(k))
                counts = rng.multinomial(n, matrix @ truth)
                result = fit(dict(zip(LABELS, counts)), reference, sparse=sparse, select=select)
                estimate = np.array([s["exposure"] for s in result["signatures"]])
                group.append({"sampleId": len(samples)+len(group)+1, "count": n, "complexity": k,
                                  "observed": counts.tolist(), "identification": identification(truth, estimate),
                                  "true": dict(zip(ids, truth.tolist())), "estimated": dict(zip(ids, estimate.tolist())),
                                  "cosine": cosine(truth, estimate), "mae": float(np.abs(truth-estimate).mean()),
                                  "reconstruction": result["reconstruction"]["cosineSimilarity"]})
            groups.append(dict(count=n, complexity=k, **summarize(group)))
            samples.extend(group)
    return dict(**metadata, seed=seed, pool=POOL, summary=summarize(samples),
                method="forward" if select else ("sparse05" if sparse else "nnls"), activeThreshold=ACTIVE, channels=LABELS,
                groups=groups, samples=samples)
