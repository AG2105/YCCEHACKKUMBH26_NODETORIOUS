"""Label-invariant synthetic clonal assignment evaluation."""
import json
from pathlib import Path

import numpy as np
from scipy.optimize import linear_sum_assignment
from sklearn.metrics import adjusted_rand_score

from app.services.clonal_analysis import infer
from app.services.contract_validation import validate


def assignment_accuracy(truth: list[str], predicted: list[str]) -> float:
    if len(truth) != len(predicted) or not truth:
        raise ValueError("Aligned, nonempty assignments required")
    true_values = sorted(set(truth))
    pred_values = sorted(set(predicted))
    counts = np.zeros((len(true_values), len(pred_values)), dtype=int)
    for actual, estimate in zip(truth, predicted, strict=True):
        counts[true_values.index(actual), pred_values.index(estimate)] += 1
    row, column = linear_sum_assignment(-counts)
    return float(counts[row, column].sum() / len(truth))


def run(manifest: Path, seed: int) -> dict[str, float]:
    """Evaluate supplied truth cases. seed reserved for common evaluation CLI.

    Manifest is {"cases":[{"request":"file.json","truth":{"mutation-id":"clone"}}]}.
    Each request must be a canonical ProfileAnalysisRequest. No truth enters infer.
    """
    specification = json.loads(manifest.read_text(encoding="utf-8"))
    cases = specification["cases"]
    if not cases:
        raise ValueError("No evaluation cases")
    ari, accuracy = [], []
    for case in cases:
        path = manifest.parent / case["request"]
        request = json.loads(path.read_text(encoding="utf-8"))
        validate("ProfileAnalysisRequest", request)
        result = infer(request, seed=seed)
        predicted = {
            mid: clone["cloneId"]
            for clone in result["clones"] for mid in clone["mutationIds"]
        }
        truth = case["truth"]
        if not predicted or set(truth) != set(predicted):
            raise ValueError("Truth must cover exactly the inferred mutations")
        ids = sorted(truth)
        actual = [str(truth[mid]) for mid in ids]
        estimate = [predicted[mid] for mid in ids]
        ari.append(adjusted_rand_score(actual, estimate))
        accuracy.append(assignment_accuracy(actual, estimate))
    return {
        "cases": float(len(cases)),
        "mean_adjusted_rand_index": float(np.mean(ari)),
        "mean_matched_assignment_accuracy": float(np.mean(accuracy)),
    }
