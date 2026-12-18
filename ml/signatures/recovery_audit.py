"""Run from repository root with python -m ml.signatures.recovery_audit."""
import csv
import json

import numpy as np

from .benchmark import benchmark
from .pcawg import compare, fit, load, spectra
from .pcawg_download import CACHE, fetch


def audit():
    CACHE.mkdir(exist_ok=True)
    header, rows, labels = spectra()
    with fetch("PCAWG_sigProfiler_SBS_signatures_in_samples.csv").open() as stream:
        published = {}
        for row in csv.DictReader(stream):
            key = row["Cancer Types"] + "::" + row["Sample Names"]
            if key in published:
                raise ValueError("Duplicate specimen")
            published[key] = {k: float(v) for k, v in row.items() if k.startswith("SBS") and float(v)}
    reference = load("GRCh37")
    report = {"spectra": len(header)-2, "published": len(published)}
    if len(set(header)) != len(header):
        raise ValueError("Duplicate spectrum")
    for select in (False, True):
        scores = []
        mismatches = 0
        for i, key in enumerate(header[2:], 2):
            if key not in published:
                continue
            counts = dict(zip(labels, [int(row[i]) for row in rows], strict=True))
            if sum(counts.values()) != sum(published[key].values()) or not sum(counts.values()):
                mismatches += 1
                continue
            result = compare(fit(counts, reference, select=select), published[key])
            scores.append([result["labelCosine"], result["reconstruction"]["cosineSimilarity"]])
        label, reconstruction = np.mean(scores, axis=0)
        report["forward" if select else "nnls"] = {
            "matched": len(scores), "countMismatchOrEmpty": mismatches,
            "publishedLabelAgreement": label, "reconstruction": reconstruction,
            "synthetic": {seed: benchmark(seed, select=select)["summary"]
                          for seed in (42, 731, 2026, 9901)},
        }
    return report


if __name__ == "__main__":
    print(json.dumps(audit(), indent=2, allow_nan=False))
