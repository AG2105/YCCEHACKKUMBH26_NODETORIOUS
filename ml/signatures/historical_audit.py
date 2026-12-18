"""Donor-grouped cross-validation of historical PCAWG label prediction."""
import csv
import json

import numpy as np
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import normalize

from .pcawg import fetch, legacy_profiles, spectra
from .sbs96 import LABELS


def run():
    header, rows, labels = spectra()
    with fetch("pcawg_sample_sheet.tsv").open() as stream:
        donors = {}
        for row in csv.DictReader(stream, delimiter="\t"):
            key, donor = row["icgc_specimen_id"], row["icgc_donor_id"]
            if donors.setdefault(key, donor) != donor:
                raise ValueError("Conflicting donors")
    with fetch("PCAWG_sigProfiler_SBS_signatures_in_samples.csv").open() as stream:
        published = {r["Cancer Types"]+"::"+r["Sample Names"]: r for r in csv.DictReader(stream)}
    included = [i for i,k in enumerate(header[2:], 2) if donors.get(k.split("::")[1])]
    keys = [header[i] for i in included]
    groups = [donors[k.split("::")[1]] for k in keys]
    historical = legacy_profiles()
    ids = [k for k in historical if k in published[keys[0]]]
    profiles = np.array([historical[k] for k in ids])
    y = np.array([[float(published[key][k]) for k in ids] for key in keys])
    counts = np.array([[rows[labels.index(k)][i] for i in included] for k in LABELS], dtype=float).T
    if not np.array_equal(y.sum(1), counts.sum(1)) or not all(groups):
        raise ValueError("Invalid linkage")
    tissue = np.array([key.split("::")[0] for key in keys])
    x = np.column_stack([normalize(counts, norm="l1"), np.log1p(counts.sum(1)),
                         tissue[:, None] == np.unique(tissue)])
    predicted = np.zeros_like(y)
    for train, test in GroupKFold(5).split(x, groups=groups):
        model = ExtraTreesRegressor(n_estimators=64, min_samples_leaf=2, random_state=42)
        predicted[test] = model.fit(x[train], normalize(y[train], norm="l1")).predict(x[test])
    scores = (normalize(predicted)*normalize(y)).sum(1)
    return {"unlinked": len(header)-2-len(keys), "samples": len(keys), "donors": len(set(groups)), "mean": float(scores.mean()),
                "median": float(np.median(scores)), "fractionAbove090": float((scores >= .9).mean()),
                "reconstruction": float((normalize(predicted @ profiles)*normalize(counts)).sum(1).mean())}


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
