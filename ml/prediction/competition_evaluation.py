"""Run the matched-cohort experimental Phase 3 comparison without changing frozen files."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.optimize import brentq
from scipy.special import expit, logit
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression, SGDClassifier
from sklearn.metrics import roc_auc_score, roc_curve
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from ml.pathways.network import NetworkParameters, PathwayIndex, Walk, propagate
from ml.pathways.references import Reference
from ml.pathways.references import load as load_reactome
from ml.pathways.string_graph import graph_from_edges, load_graph
from ml.profiling.benchmark import environment, measure

from . import baseline, dataset
from . import competition_model as inference

SEEDS = (42, 731, 2026)
SPLITS = ("train", "validation", "test")
ELIGIBILITY = {
    "cohort": "METABRIC",
    "endpoint": "CLAUDIN_SUBTYPE Basal vs the other five named classes",
    "assay": "confirmed METABRIC_173 primary tumor",
    "officialGate": "BLOCKED",
    "SBS96_ID83": "BLOCKED: targeted panel without calibrated assay-specific opportunity profiles",
    "jointTCGA_DepMap": "BLOCKED: no verified joint sample/assay/outcome snapshot or official split",
    "testPartition": "Previously reported cohort 4; retrospective replay, not independent validation",
}


def projection(genes, reference, graph):
    index = PathwayIndex(reference, graph.genes)
    walk = Walk(graph)
    params = NetworkParameters()
    result = []
    for gene in genes:
        _, outside, values, background, patient, null = propagate(
            walk, index, {gene}, params
        )
        if not patient["converged"] or not null["converged"]:
            raise ValueError("Network feature projection did not converge")
        result.append(index.aggregate(values, background, outside)["excessMean"])
    return {
        row[0]: vector.tolist()
        for row, vector in zip(index.rows, np.array(result).T, strict=True)
    }


def panel_graph(graph, genes):
    old = [i for i, gene in enumerate(graph.genes) if gene in genes]
    names = tuple(graph.genes[i] for i in old)
    matrix = graph.adjacency()[old, :][:, old]
    coords = matrix.tocoo()
    keep = coords.row < coords.col
    return graph_from_edges(
        names,
        coords.row[keep],
        coords.col[keep],
        np.rint(1000 * coords.data[keep]).astype(int),
        700,
        True,
    )


def feature_spec(genes, paths):
    reference = load_reactome()
    subset = Reference(
        reference.approved,
        {key: reference.pathways[key] for key in paths},
        reference.sources,
        reference.excluded,
    )
    graph = load_graph(scope="panel")
    reduced = panel_graph(graph, set(genes))
    specs = {
        "genes": genes,
        "pathways": paths,
        "networks": {
            "network": projection(genes, subset, graph),
            "restrictedNetwork": projection(genes, subset, reduced),
        },
    }
    details = {
        "scope": dict(graph.provenance),
        "edgeThreshold": 700,
        "weighted": True,
        "restart": 0.35,
        "tolerance": 1e-9,
        "maxIterations": 200,
        "nodes": len(graph.genes),
        "assayOnlyNodes": len(reduced.genes),
        "edges": graph.adjacency().nnz // 2,
        "assayOnlyEdges": reduced.adjacency().nnz // 2,
        "assayGenesRepresented": len(set(graph.genes) & set(genes)),
    }
    return specs, details


def configurations():
    for c in (0.03, 0.3, 3.0):
        yield (
            f"L2_C{c}",
            LogisticRegression(C=c, max_iter=2500, tol=1e-6, random_state=42),
        )
    for ratio in (0.25, 0.75):
        for alpha in (0.003, 0.03):
            yield (
                f"elastic_alpha{alpha}_ratio{ratio}",
                SGDClassifier(
                    loss="log_loss",
                    penalty="elasticnet",
                    alpha=alpha,
                    l1_ratio=ratio,
                    max_iter=1000,
                    tol=1e-4,
                    average=True,
                    random_state=42,
                ),
            )
    for depth in (1, 2):
        yield (
            f"tree_depth{depth}",
            GradientBoostingClassifier(
                max_depth=depth,
                min_samples_leaf=25,
                n_estimators=45,
                learning_rate=0.06,
                random_state=42,
            ),
        )


def select(x, y):
    folds = [
        list(StratifiedKFold(4, shuffle=True, random_state=seed).split(x, y))
        for seed in SEEDS
    ]
    results, best = {}, None
    for name, classifier in configurations():
        pipeline = make_pipeline(StandardScaler(), classifier)
        per_seed = [
            cross_val_score(pipeline, x, y, scoring="roc_auc", cv=split).tolist()
            for split in folds
        ]
        results[name] = {
            "foldAUROC": per_seed,
            "seedMeanAUROC": np.mean(per_seed, axis=1).tolist(),
            "meanAUROC": float(np.mean(per_seed)),
        }
        if best is None or results[name]["meanAUROC"] > results[best[0]]["meanAUROC"]:
            best = name, pipeline
    return best[0], best[1].fit(x, y), results


def serialize(pipeline):
    scale, fit = pipeline.steps[0][1], pipeline.steps[1][1]
    preprocessing = {"mean": scale.mean_.tolist(), "scale": scale.scale_.tolist()}
    if isinstance(fit, (LogisticRegression, SGDClassifier)):
        return {
            **preprocessing,
            "kind": "linear",
            "coefficients": fit.coef_[0].tolist(),
            "intercept": float(fit.intercept_[0]),
        }
    trees = [
        {
            "feature": t.tree_.feature.tolist(),
            "threshold": t.tree_.threshold.tolist(),
            "left": t.tree_.children_left.tolist(),
            "right": t.tree_.children_right.tolist(),
            "value": t.tree_.value[:, 0, 0].tolist(),
        }
        for (t,) in fit.estimators_
    ]
    return {
        **preprocessing,
        "kind": "tree",
        "intercept": float(logit(fit.init_.class_prior_[1])),
        "learningRate": fit.learning_rate,
        "trees": trees,
    }


def calibrate(scores, targets):
    offset = float(
        brentq(lambda o: expit(scores + o).mean() - targets.mean(), -100.0, 100.0)
    )
    probabilities = expit(scores + offset)
    fpr, tpr, thresholds = roc_curve(targets, probabilities)
    idx = np.argmax((tpr - fpr)[1:]) + 1
    return offset, float(thresholds[idx])


def test_metrics(y, p, threshold, replicates):
    result = baseline.score(y, p, threshold)
    result.update(
        sensitivity=float((p[y == 1] >= threshold).mean()),
        specificity=float((p[y == 0] < threshold).mean()),
    )
    yb, pb = y[replicates], p[replicates]
    positive = yb == 1
    n1, n0 = positive.sum(axis=1), (~positive).sum(axis=1)
    boot = baseline.bootstrap(y, p, replicates)
    boot["sensitivity"] = ((pb >= threshold) & positive).sum(axis=1) / n1
    boot["specificity"] = ((pb < threshold) & ~positive).sum(axis=1) / n0
    boot["balancedAccuracy"] = (boot["sensitivity"] + boot["specificity"]) / 2
    boot["brier"] = ((pb - yb) ** 2).mean(axis=1)
    return result, boot


def groups(genes, paths):
    panel = [f"gene:{g}" for g in genes]

    def cols(kind):
        return [f"{kind}:{p}" for p in paths]

    return {
        "top10": [f"gene:{g}" for g in dataset.TEN],
        "mutation": panel,
        "direct": cols("direct"),
        "ora": cols("ora"),
        "network": cols("network"),
        "mutationDirect": panel + cols("direct"),
        "mutationORA": panel + cols("ora"),
        "mutationNetwork": panel + cols("network"),
        "mutationDirectNetwork": panel + cols("direct") + cols("network"),
        "mutationDirectRestrictedNetwork": panel
        + cols("direct")
        + cols("restrictedNetwork"),
    }


def run(output):
    records, genes, paths, audit = dataset.load()
    all_ids = [row.patient for rows in records.values() for row in rows]
    if len(set(all_ids)) != len(all_ids):
        raise ValueError("Patient leakage")
    spec, graph = feature_spec(genes, paths)
    setups = groups(genes, paths)
    training = np.array([row.subtype == "Basal" for row in records["train"]], dtype=int)
    development = np.array(
        [row.subtype == "Basal" for row in records["validation"]], dtype=int
    )
    fitted = {}
    for name, columns in setups.items():
        x = inference.features([row.genes for row in records["train"]], spec, columns)
        method, estimator, cv = select(x, training)
        encoded = serialize(estimator)
        dev_x = inference.features(
            [row.genes for row in records["validation"]], spec, columns
        )
        score = inference.raw_scores(dev_x, encoded)
        np.testing.assert_allclose(
            score, estimator.decision_function(dev_x), atol=1e-12
        )
        offset, threshold = calibrate(score, development)
        fitted[name] = (
            encoded,
            offset,
            threshold,
            method,
            cv,
            float(roc_auc_score(development, score)),
        )
        print(name, method, round(cv[method]["meanAUROC"], 5), flush=True)
    candidates = [
        name
        for name in fitted
        if name not in {"top10", "mutationDirectRestrictedNetwork"}
    ]
    chosen = max(
        candidates, key=lambda name: fitted[name][4][fitted[name][3]]["meanAUROC"]
    )
    encoded, offset, threshold, method, _, _ = fitted[chosen]
    split_records = {
        key: {
            "patients": len(records[key]),
            "idSHA256": hashlib.sha256(
                "\n".join(sorted(p.patient for p in records[key])).encode()
            ).hexdigest(),
        }
        for key in SPLITS
    }
    # The winner, preprocessing, calibration and threshold are persisted before reading the replay outcomes.
    artifact_spec = {
        **spec,
        "networks": {
            key: value
            for key, value in spec["networks"].items()
            if any(col.startswith(key + ":") for col in setups[chosen])
        },
    }
    artifact = {
        "modelVersion": inference.VERSION,
        "assay": inference.ASSAY,
        "task": ELIGIBILITY["endpoint"],
        "model": encoded,
        "featureSpec": artifact_spec,
        "featureOrder": setups[chosen],
        "featureGroup": chosen,
        "selectedEstimator": method,
        "threshold": threshold,
        "calibrationOffset": offset,
        "trainingSources": {key: row["pin"] for key, row in audit["files"].items()},
        "referenceSources": audit["references"],
        "graph": graph,
        "dependencyVersions": environment(),
        "splitFingerprints": split_records,
        "variantClasses": sorted(dataset.INCLUDED),
    }
    artifact_path = output / inference.ARTIFACT.name
    raw = (json.dumps(artifact, indent=2, allow_nan=False) + "\n").encode()
    with artifact_path.open("xb") as stream:
        stream.write(raw)
    sha = hashlib.sha256(raw).hexdigest()
    test = np.array([row.subtype == "Basal" for row in records["test"]], dtype=int)
    for key, values in zip(SPLITS, (training, development, test), strict=True):
        split_records[key]["basal"] = int(values.sum())
    replicas = baseline.resamples(test)
    predictions = {"prior": np.full(len(test), training.mean())}
    metrics, distributions = {}, {}
    for name, columns in setups.items():
        params, off, cut, estimator, cv, dev_auc = fitted[name]
        x = inference.features([row.genes for row in records["test"]], spec, columns)
        predictions[name] = expit(inference.raw_scores(x, params) + off)
        metrics[name] = {
            "selectedEstimator": estimator,
            "candidates": cv,
            "validationAUROC": dev_auc,
            "calibrationOffset": off,
            "threshold": cut,
        }
    metrics["prior"] = {"threshold": 0.5}
    for name, pred in predictions.items():
        report, boot = test_metrics(test, pred, metrics[name]["threshold"], replicas)
        metrics[name].update(
            test=report, ci95={k: baseline.interval(v) for k, v in boot.items()}
        )
        distributions[name] = boot
    pairs = [
        (chosen, "top10"),
        ("mutation", "top10"),
        ("mutationDirect", "mutation"),
        ("mutationNetwork", "mutation"),
        ("mutationORA", "mutation"),
        ("mutationDirectNetwork", "mutationDirect"),
        ("mutationDirectRestrictedNetwork", "mutationDirectNetwork"),
    ]
    deltas = {
        f"{left}-{right}": {
            k: {
                "estimate": metrics[left]["test"][k] - metrics[right]["test"][k],
                "ci95": baseline.interval(
                    distributions[left][k] - distributions[right][k]
                ),
            }
            for k in distributions[left]
        }
        for left, right in pairs
    }
    disk = inference.load(artifact_path, expected_sha256=sha)
    served = [
        inference.predict(row.genes, assay=inference.ASSAY, artifact=disk)[
            "basalProbability"
        ]
        for row in records["test"]
    ]
    np.testing.assert_allclose(served, predictions[chosen], atol=1e-12)
    example = records["validation"][0].genes
    benchmark = {
        "coldLoad": measure(
            lambda: inference.load(artifact_path, expected_sha256=sha),
            {"bytes": len(raw)},
            n=40,
            reset=inference._verified_bytes.cache_clear,
        ),
        "warmPrediction": measure(
            lambda: inference.predict(example, assay=inference.ASSAY, artifact=disk),
            {"features": len(setups[chosen])},
            n=100,
        ),
    }
    return {
        "eligibility": ELIGIBILITY,
        "winnerByTrainingCV": chosen,
        "artifactSHA256": sha,
        "seeds": SEEDS,
        "splits": split_records,
        "cohortAudit": audit,
        "graphFeatures": graph,
        "models": metrics,
        "pairedTestDeltas": deltas,
        "benchmark": benchmark,
        "testProbabilities": {
            name: values.tolist() for name, values in predictions.items()
        },
        "testObservedLabels": test.tolist(),
        "bootstrap": {
            "seed": baseline.SEED,
            "replicates": baseline.REPLICATES,
            "stratifiedByOutcome": True,
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="New directory for the experiment artifacts",
    )
    args = parser.parse_args()
    args.output.mkdir()
    result = run(args.output)
    with (args.output / "competition_evaluation.json").open(
        "x", encoding="utf8"
    ) as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write("\n")
