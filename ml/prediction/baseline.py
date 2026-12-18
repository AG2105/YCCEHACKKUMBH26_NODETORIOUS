"""Fixed model comparison. No feature selection, tuning or refitting after training."""

import platform
from collections import Counter

import numpy as np
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    balanced_accuracy_score,
    brier_score_loss,
    roc_auc_score,
)

from .dataset import INCLUDED, SPLITS, TEN, load, sha

VERSION = "0.1.0"
FEATURE_VERSION = "metabric-panel-v1"
SEED = 42
REPLICATES = 2000


def features(records, genes, sets):
    return np.array(
        [
            [int(g in p.genes) for g in genes]
            + [len(p.genes.intersection(members)) for members in sets.values()]
            for p in records
        ],
        dtype=float,
    )


def score(y, p, cut):
    predicted = p >= cut
    return {
        "auroc": float(roc_auc_score(y, p)),
        "averagePrecision": float(average_precision_score(y, p)),
        "balancedAccuracy": float(balanced_accuracy_score(y, predicted)),
        "brier": float(brier_score_loss(y, p)),
        "meanProbability": float(p.mean()),
        "tp": int(predicted[y == 1].sum()),
        "fp": int(predicted[y == 0].sum()),
    }


def resamples(y):
    rng = np.random.default_rng(SEED)
    return np.column_stack(
        [
            rng.choice(ids, (REPLICATES, len(ids)), replace=True)
            for ids in (np.flatnonzero(y == v) for v in (0, 1))
        ]
    )


def bootstrap(y, p, indices):
    # Compute tied-score ROC and precision-recall steps once per distinct threshold.
    yy = y[indices]
    _, rank = np.unique(-p, return_inverse=True)
    width = rank.max() + 1
    bins = rank[indices] + np.arange(len(indices))[:, None] * width

    def cumulative(mask):
        return (
            np.bincount(bins[mask], minlength=len(indices) * width)
            .reshape(len(indices), width)
            .cumsum(axis=1)
        )

    tp, fp = cumulative(yy == 1), cumulative(yy == 0)
    recall = tp / tp[:, -1:]
    fpr = fp / fp[:, -1:]
    precision = np.divide(tp, tp + fp, out=np.zeros_like(recall), where=tp + fp > 0)
    auroc = (
        (recall + np.column_stack([np.zeros(len(tp)), recall[:, :-1]]))
        * np.diff(fpr, axis=1, prepend=0)
    ).sum(axis=1) / 2
    return {
        "auroc": auroc,
        "averagePrecision": (precision * np.diff(recall, axis=1, prepend=0)).sum(
            axis=1
        ),
    }


def interval(values):
    return np.quantile(values, [0.025, 0.975]).tolist()


def train(x, y):
    if len(np.unique(y)) != 2:
        raise ValueError("Training needs both classes")
    return LogisticRegression(
        C=1.0, solver="lbfgs", max_iter=2000, random_state=SEED, tol=1e-8
    ).fit(x, y)


def export(analysis_id, name, probability, threshold):
    from contracts.python.validate import validate_contract

    payload = {
        "schemaVersion": "1.0.0",
        "analysisId": analysis_id,
        "predictionTask": "METABRIC CLAUDIN_SUBTYPE Basal vs other named",
        "predictedClass": "Basal" if probability >= threshold else "Other",
        "continuousResponse": None,
        "classProbabilities": [
            {"classId": "Basal", "probability": probability},
            {"classId": "Other", "probability": 1 - probability},
        ],
        "featureContributions": [],
        "modelId": name,
        "modelVersion": VERSION,
        "uncertainty": None,
        "featureSchemaVersion": FEATURE_VERSION,
        "warnings": [
            {
                "code": "RESEARCH_ONLY",
                "message": f"Internal research estimate. Basal threshold {threshold!r}. Calibration not established.",
            }
        ],
    }
    if validate_contract("PredictionResult", payload):
        raise ValueError("PredictionResult validation failed")
    return payload


def evaluate():
    groups, genes, sets, audit = load()
    y = {
        k: np.array([int(r.subtype == "Basal") for r in rows])
        for k, rows in groups.items()
    }
    if any(len(np.unique(v)) != 2 for v in y.values()):
        raise ValueError("Each partition must contain both labels")
    patients = [p.patient for rows in groups.values() for p in rows]
    if len(patients) != len(set(patients)):
        raise ValueError("Patient leakage")
    split = {
        k: [
            {"patient": r.patient, "sample": r.sample, "cohort": r.cohort} for r in rows
        ]
        for k, rows in groups.items()
    }
    prevalence = float(y["train"].mean())
    output = {
        "modelVersion": VERSION,
        "featureVersion": FEATURE_VERSION,
        "target": "METABRIC CLAUDIN_SUBTYPE Basal vs other named",
        "assembly": "GRCh37",
        "cohortAssignment": SPLITS,
        "variantClasses": sorted(INCLUDED),
        "fit": {"solver": "lbfgs", "penalty": "L2", "C": 1.0, "classWeight": None},
        "seed": SEED,
        "bootstrapReplicates": REPLICATES,
        "environment": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "sklearn": sklearn.__version__,
        },
        "data": audit,
        "pathways": sets,
        "groups": {},
        "models": {},
    }
    for key, rows in groups.items():
        output["groups"][key] = {
            "n": len(rows),
            "classes": dict(Counter(p.subtype for p in rows)),
            "prevalence": float(y[key].mean()),
            "splitDigest": sha("\n".join(sorted(r.patient for r in rows)).encode()),
        }
    samples = resamples(y["test"])
    boot = {}
    for name, columns, paths in [
        ("prior", [], {}),
        ("ten", TEN, {}),
        ("panel", genes, {}),
        ("panelReactome", genes, sets),
    ]:
        threshold = prevalence if columns else 0.5
        model = {"features": [*columns, *paths], "threshold": threshold}
        if columns:
            classifier = train(features(groups["train"], columns, paths), y["train"])
            model.update(
                coefficients=classifier.coef_[0].tolist(),
                intercept=float(classifier.intercept_[0]),
            )
        else:
            model["prior"] = prevalence
        for key in ["validation", "test"]:
            rows = groups[key]
            p = (
                classifier.predict_proba(features(rows, columns, paths))[:, 1]
                if columns
                else np.full(len(rows), prevalence)
            )
            model[key] = score(y[key], p, threshold)
            if key == "test":
                boot[name] = bootstrap(y[key], p, samples)
                model["testCI95"] = {
                    metric: interval(v) for metric, v in boot[name].items()
                }
                export("offline-validation", name, float(p[0]), threshold)
        output["models"][name] = model
    output["pairedTestDelta"] = {}
    for left, right in [
        ("panelReactome", "ten"),
        ("panelReactome", "panel"),
        ("panel", "ten"),
        ("ten", "prior"),
    ]:
        output["pairedTestDelta"][left + "-" + right] = {
            metric: {
                "estimate": output["models"][left]["test"][metric]
                - output["models"][right]["test"][metric],
                "ci95": interval(boot[left][metric] - boot[right][metric]),
            }
            for metric in boot[left]
        }
    return output, split
