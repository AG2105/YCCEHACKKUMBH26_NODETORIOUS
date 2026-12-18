"""Reproduce the fitted panel and audit calibration without test outcomes."""

import json
from itertools import pairwise
from pathlib import Path

import numpy as np
from scipy.optimize import brentq
from scipy.special import expit
from scipy.stats import binomtest
from sklearn.model_selection import StratifiedKFold

from .baseline import FEATURE_VERSION, SEED, VERSION, features, train
from .dataset import DATA, HASHES, INCLUDED, REVISION, SPLITS, load, sha

ROOT = Path(__file__).parent
MODEL = ROOT / f"panel-{VERSION}.json"
BINS = [0, 0.05, 0.1, 0.2, 0.5, 1]


def reliability(y, p, draws):
    bins = []
    for low, high in pairwise(BINS):
        mask = (p >= low) & ((p < high) if high < 1 else (p <= 1))
        n = int(mask.sum())
        if not n:
            continue
        k = int(y[mask].sum())
        bounds = binomtest(k, n).proportion_ci(method="wilson")
        bins.append(
            {
                "bounds": [low, high],
                "n": n,
                "positives": k,
                "mean": float(p[mask].mean()),
                "observed": k / n,
                "wilson95": [float(bounds.low), float(bounds.high)],
            }
        )
    loss = (y - p) ** 2
    return {
        "brier": float(loss.mean()),
        "brier95": np.quantile(loss[draws].mean(axis=1), [0.025, 0.975]).tolist(),
        "mean": float(p.mean()),
        "bins": bins,
    }


def calibration(y, logits):
    """Fit one log-odds offset to each validation training fold."""
    calibrated = np.empty(len(y))
    offsets = []
    for fit_idx, holdout in StratifiedKFold(5, shuffle=True, random_state=SEED).split(
        logits, y
    ):
        offset = brentq(
            lambda b, idx=fit_idx: expit(logits[idx] + b).mean() - y[idx].mean(),
            -50,
            50,
        )
        calibrated[holdout] = expit(logits[holdout] + offset)
        offsets.append(offset)
    raw = expit(logits)
    draws = np.random.default_rng(SEED).integers(len(y), size=(10000, len(y)))
    diff = (calibrated - y) ** 2 - (raw - y) ** 2
    ci = np.quantile(diff[draws].mean(axis=1), [0.025, 0.975]).tolist()
    return {
        "seed": SEED,
        "n": len(y),
        "positives": int(y.sum()),
        "raw": reliability(y, raw, draws),
        "offsetOOF": reliability(y, calibrated, draws),
        "foldOffsets": offsets,
        "brierDelta": float(diff.mean()),
        "delta95": ci,
    }


def build():
    groups, genes, _, audit = load()
    partitions = {}
    seen = set()
    for name, records in groups.items():
        ids = [r.patient for r in records]
        if (
            len(set(ids)) != len(ids)
            or seen.intersection(ids)
            or any(SPLITS[r.cohort] != name for r in records)
        ):
            raise ValueError("Invalid patient partitions")
        seen.update(ids)
        partitions[name] = sha("\n".join(sorted(ids)).encode())
    x = features(groups["train"], genes, {})
    y = np.array([int(p.subtype == "Basal") for p in groups["train"]])
    fitted = train(x, y)
    if len(genes) != 168 or not np.isin(x, [0, 1]).all():
        raise ValueError("Unexpected training features")
    validation = groups["validation"]
    comparison = calibration(
        np.array([int(p.subtype == "Basal") for p in validation]),
        fitted.decision_function(features(validation, genes, {})),
    )
    model = {
        "format": 1,
        "modelId": "panel",
        "modelVersion": VERSION,
        "featureSchemaVersion": FEATURE_VERSION,
        "target": "METABRIC CLAUDIN_SUBTYPE Basal vs other named",
        "calibration": "none",
        "preprocessing": {
            "encoding": "binary presence of qualifying reported mutation",
            "missing": "reject",
            "variantClasses": sorted(INCLUDED),
            "assembly": "GRCh37",
            "panel": "METABRIC_173",
            "excluded": audit["unmatchedMAF"],
            "scaling": "identity",
        },
        "features": genes,
        "coefficients": fitted.coef_[0].tolist(),
        "intercept": float(fitted.intercept_[0]),
        "threshold": float(y.mean()),
        "trainingCounts": x.sum(axis=0).astype(int).tolist(),
        "maxBurden": int(x.sum(axis=1).max()),
        "trainingN": len(y),
        "trainingBasal": int(y.sum()),
        "source": {
            "revision": REVISION,
            "study": "brca_metabric",
            "pins": HASHES,
            "hgnc": next(
                {k: r[k] for k in ("datasetVersion", "url", "sha256")}
                for r in audit["references"]
                if r["database"] == "HGNC"
            ),
            "cohorts": SPLITS,
            "patientDigests": partitions,
            "seed": SEED,
            "fit": "L2 logistic regression C=1 lbfgs tol=1e-8 max_iter=2000 unweighted",
        },
    }
    return model, comparison


def verify_baseline(model, directory):
    report = json.loads((directory / "evaluation.json").read_text())
    split = json.loads((directory / "split.json").read_text())
    groups, _, _, _ = load()
    for name, records in groups.items():
        if split[name] != [
            {"patient": r.patient, "sample": r.sample, "cohort": r.cohort}
            for r in records
        ]:
            raise ValueError("Saved split changed")
        if (
            report["groups"][name]["splitDigest"]
            != model["source"]["patientDigests"][name]
        ):
            raise ValueError("Patient digest mismatch")
    saved = report["models"]["panel"]
    if any(
        model[k] != saved[k]
        for k in ("features", "coefficients", "intercept", "threshold")
    ):
        raise ValueError("Panel differs from the saved fit")


def serialize(model):
    return (
        json.dumps(model, sort_keys=True, indent=2, allow_nan=False) + "\n"
    ).encode()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", type=Path, default=DATA / "final")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    model, comparison = build()
    verify_baseline(model, args.baseline)
    raw = serialize(model)
    if args.output:
        with args.output.open("xb") as stream:
            stream.write(raw)
    elif raw != serialize(json.loads(MODEL.read_text())):
        raise ValueError("Artifact differs from rebuilt fit")
    print(json.dumps({"modelSHA256": sha(raw), "calibration": comparison}, indent=2))
