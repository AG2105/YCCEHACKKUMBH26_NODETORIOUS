"""Leakage-aware binary benchmark from approved, precomputed biological features.

No data acquisition or label inference. Run only on reviewed public cohort tables.
The fixed baseline is gene-presence features for ten predefined oncogenes.
The proposed model uses SBS signature and pathway features with identical splits.
"""
import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

BASELINE = ["KRAS", "NRAS", "HRAS", "BRAF", "EGFR", "ERBB2", "PIK3CA", "KIT", "MET", "ALK"]


def evaluate(table, held_out, metadata, output):
    required = {"sampleId", "patientId", "cohortId", "label", *["gene_" + g for g in BASELINE]}
    if not required <= set(table) or table["sampleId"].duplicated().any():
        raise ValueError("Missing required fields or duplicate samples")
    if table[["sampleId", "patientId", "cohortId", "label"]].isna().any().any():
        raise ValueError("Missing identity or labels")
    train = table[table.cohortId != held_out]
    test = table[table.cohortId == held_out]
    if set(train.patientId) & set(test.patientId) or set(train.label) != {0, 1} or set(test.label) != {0, 1}:
        raise ValueError("Patient leakage, empty split, or non-binary task")
    if not all(metadata.get(k) for k in ("datasetVersion", "sourceUrl", "license", "task", "featureExtractionVersion", "preRegisteredHeldOutCohort")) or metadata["preRegisteredHeldOutCohort"] != held_out:
        raise ValueError("Reviewed dataset, license, task and pre-registered split required")
    if metadata.get("featuresFitOnHeldOut") is not False:
        raise ValueError("Must certify fixed/reference feature extraction without held-out fitting")
    signatures = sorted(c for c in table if c.startswith("sig_"))
    pathways = sorted(c for c in table if c.startswith("path_"))
    if not signatures or not pathways:
        raise ValueError("Actual signature and pathway features required")
    groups = {"hotspot": ["gene_" + g for g in BASELINE], "proposed": signatures + pathways,
              "signatures_only": signatures, "pathways_only": pathways}
    output.mkdir(exist_ok=False, parents=True)
    results = {}
    for name, columns in groups.items():
        if train[columns].isna().all(axis=0).any():
            raise ValueError("Training feature entirely missing")
        if not np.isfinite(table[columns].to_numpy(dtype=float)[~table[columns].isna()]).all():
            raise ValueError("Nonfinite features")
        model = make_pipeline(SimpleImputer(strategy="median", add_indicator=True), StandardScaler(),
                              LogisticRegression(max_iter=2000, random_state=42))
        model.fit(train[columns], train.label)
        predictions = model.predict_proba(test[columns])[:, 1]
        rng = np.random.default_rng(42)
        patients = np.array(sorted(set(test.patientId)))
        scores = []
        for _ in range(1000):
            selected = rng.choice(patients, len(patients), replace=True)
            indexes = np.concatenate([np.flatnonzero(test.patientId.to_numpy() == p) for p in selected])
            if len(set(test.label.iloc[indexes])) == 2:
                scores.append(roc_auc_score(test.label.iloc[indexes], predictions[indexes]))
        results[name] = {"auroc": float(roc_auc_score(test.label, predictions)),
                         "patientBootstrap95CI": np.quantile(scores, [0.025, 0.975]).tolist() if scores else None,
                         "featureCount": len(columns)}
        joblib.dump({"model": model, "features": columns, "modelVersion": "logistic-benchmark-1", "metadata": metadata}, output / (name + ".joblib"))
    report = {"schemaVersion": "evaluation-1", "trainSamples": len(train), "testSamples": len(test),
              "heldOutCohort": held_out, "baselineGenesPredefined": BASELINE,
              "models": results, "proposedMinusBaselineAUROC": results["proposed"]["auroc"] - results["hotspot"]["auroc"],
              "interpretation": "Observed benchmark only; no guaranteed improvement or clinical calibration",
              "metadata": metadata}
    (output / "evaluation.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--features", type=Path, required=True)
    parser.add_argument("--metadata", type=Path, required=True)
    parser.add_argument("--held-out-cohort", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    metadata = json.loads(args.metadata.read_text())
    metadata["featureTableSha256"] = hashlib.sha256(args.features.read_bytes()).hexdigest()
    evaluate(pd.read_csv(args.features), args.held_out_cohort, metadata, args.output)


if __name__ == "__main__":
    main()
