"""Paired synthetic comparison. Run from the repository root."""

from .benchmark import benchmark


def compare():
    baseline = benchmark(42)
    sparse = benchmark(42, sparse=True)
    for a, b in zip(baseline["samples"], sparse["samples"], strict=True):
        if any(a[key] != b[key] for key in ("sampleId", "true", "observed")):
            raise ValueError("unpaired evaluation")
    return baseline, sparse


def nonzero(weights):
    return ", ".join(f"{key} {value:.3%}" for key, value in
                     sorted(weights.items(), key=lambda pair: -pair[1]) if value)


def report(pair):
    yield "# Phase 1 paired validation"
    yield ""
    yield "GRCh38 COSMIC v3.6, seed 42. Each cell contains 20 mixtures. Columns show mean exposure cosine, percentage reaching 0.90, and mean reconstructed spectrum cosine."
    yield ""
    yield "| SNVs | True signatures | NNLS exposure | Pass | Spectrum | Sparse exposure | Pass | Spectrum |"
    yield "|---:|---:|---:|---:|---:|---:|---:|---:|"
    for a, b in zip(*(run["groups"] + [run["summary"]] for run in pair), strict=True):
        cells = [f"{g['mean']:.4f} | {g['percentAtLeast090']:.2f}% | {g['meanReconstructionCosine']:.4f}" for g in (a, b)]
        yield f"| {a.get('count','All')} | {a.get('complexity','All')} | " + " | ".join(cells) + " |"
    yield ""
    yield "## Active signature identification"
    yield ""
    yield "| Method | Precision | Recall | F1 | False positive exposure | Exact set | Mean calls | Top hit |"
    yield "|---|---:|---:|---:|---:|---:|---:|---:|"
    for run in pair:
        stats = run["summary"]["identification"]
        yield f"| {run['method']} | " + " | ".join(f"{v:.4f}" for v in stats.values()) + " |"
    yield ""
    yield "Calls require at least 5% fitted exposure. Truth includes every positive generating weight. Metrics are per-sample means with zero precision for no calls. False positive exposure includes all mass outside truth, even below threshold. Top hit checks the largest weight against truth."
    yield ""
    yield "## Zero exposure cosine"
    for run in pair:
        for sample in run["samples"]:
            if sample["cosine"] == 0:
                yield ""
                yield f"**{run['method']} #{sample['sampleId']}** ({sample['count']} SNVs, spectrum cosine {sample['reconstruction']:.4f}). Truth {nonzero(sample['true'])}. All positive predictions follow."
                yield ""
                yield nonzero(sample["estimated"])


if __name__ == "__main__":
    print("\n".join(report(compare())))
