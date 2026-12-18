"""Fixed, single-process workloads. Never fit the METABRIC classifier."""

import argparse
import hashlib
import json
import os
import platform
import tempfile
import time
import tracemalloc
from importlib.metadata import version
from pathlib import Path
from unittest.mock import patch

import numpy as np
import psutil

from ml.pathways import references
from ml.pathways.engine import analyze
from ml.prediction import inference
from ml.prediction.counterfactual import counterfactual
from ml.signatures import cosmic_loader, sbs96
from ml.signatures.decomposition import fit

HERE = Path(__file__).parent
PROCESS = psutil.Process()


def environment():
    return {
        "os": platform.platform(),
        "cpu": platform.processor(),
        "logicalCPUs": os.cpu_count(),
        "ramBytes": psutil.virtual_memory().total,
        "python": platform.python_version(),
        "packages": {
            p: version(p)
            for p in (
                "numpy",
                "scipy",
                "pyfaidx",
                "scikit-learn",
                "pandas",
                "joblib",
                "threadpoolctl",
                "jsonschema",
                "referencing",
                "statsmodels",
                "psutil",
                "ruff",
                "pytest",
            )
        },
        "threadEnv": {
            k: os.environ.get(k)
            for k in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS")
        },
    }


def digest(value):
    def convert(x):
        if isinstance(x, np.ndarray):
            return x.tolist()
        if isinstance(x, (set, frozenset)):
            return sorted(x)
        return vars(x)

    return hashlib.sha256(
        json.dumps(value, sort_keys=True, default=convert, allow_nan=False).encode()
    ).hexdigest()


def measure(fn, size, n=100, reset=None):
    def call():
        if reset:
            reset()
        start = time.perf_counter_ns()
        result = fn()
        return (time.perf_counter_ns() - start) / 1e6, result

    rss = PROCESS.memory_info().rss
    first, output = call()
    signature = digest(output)
    del output
    elapsed = [call()[0] for _ in range(n)]
    if reset:
        reset()
    tracemalloc.start()
    out = fn()
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    if digest(out) != signature:
        raise ValueError("Unstable workload output")
    return {
        "input": size,
        "n": n,
        "firstMs": first,
        **dict(
            zip(
                ["medianMs", "p95Ms", "p99Ms"],
                np.percentile(elapsed, [50, 95, 99]).tolist(),
                strict=True,
            )
        ),
        "peakPythonBytes": peak,
        "rssBeforeBytes": rss,
        "rssAfterBytes": PROCESS.memory_info().rss,
        "outputSHA256": signature,
    }


def panel_record():
    return {
        "analysisId": "profile",
        "featureSchemaVersion": "metabric-panel-v1",
        **inference.DOMAIN,
        "features": {
            g: int(g in {"PIK3CA", "TP53"}) for g in inference.load_model()["features"]
        },
    }


def reset(module):
    loader = getattr(module, "_cached", None)
    if loader is not None:
        loader.cache_clear()


def run(section):
    results = {}
    if section == "panel":
        size = {"bytes": inference.MODEL.stat().st_size}
        results["coldModel"] = measure(
            inference.load_model, size, 100, lambda: reset(inference)
        )
        results["model"] = measure(inference.load_model, size)
        record = panel_record()
        size = {"genes": 168, "active": 2, "bytes": len(json.dumps(record).encode())}
        loaded = inference.load_model()
        with patch.object(inference, "load_model", lambda m=loaded: m):
            results["predictPreloaded"] = measure(
                lambda: inference.predict(record), size
            )
        results["predict"] = measure(lambda: inference.predict(record), size)
        results["counterfactual"] = measure(
            lambda: counterfactual(record, max_edits=3), {**size, "budget": 3}
        )
    elif section == "pathways":
        size = {
            "bytes": sum((references.DATA / f).stat().st_size for f in references.PINS)
        }
        results["reference"] = measure(references.load, size, 24)
        record = panel_record()
        results["explain"] = measure(
            lambda: inference.explain(record),
            {"genes": 168, "active": 2, "bytes": len(json.dumps(record).encode())},
            24,
        )
        ref = references.load()
        genes = sorted(set().union(*(g for _, g in ref.pathways.values())))
        for n in (7, 50, 250):
            query = (
                ["BRCA1", "BRCA2", "RAD51", "PALB2", "BARD1", "RAD51C", "RAD51D"]
                if n == 7
                else np.random.default_rng(42).choice(genes, n, replace=False).tolist()
            )
            results[f"ora{n}"] = measure(
                lambda q=query: analyze(q, ref),
                {"genes": n, "bytes": len(json.dumps(query).encode())},
                40,
            )
    elif section == "signatures":
        for build in ("GRCh37", "GRCh38"):
            results[build] = measure(
                lambda b=build: cosmic_loader.load(b),
                {"bytes": cosmic_loader.location(build).stat().st_size},
            )
        ref = cosmic_loader.load("GRCh38")
        probs = ref[1][:, [ref[0].index(i) for i in ("SBS1", "SBS2", "SBS3")]].mean(
            axis=1
        )
        counts = dict(
            zip(
                sbs96.LABELS,
                np.random.default_rng(42).multinomial(1000, probs).tolist(),
                strict=True,
            )
        )
        results["nnls"] = measure(
            lambda: fit(counts, ref),
            {"counts": 1000, "channels": 96, "signatures": 101},
        )
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "fixture.fa"
            path.write_bytes(b">chr1\nACGAT\n>chr2\n" + b"ACGAT" * 1000 + b"\n")
            with patch.dict(sbs96.BUILDS, {"GRCh38": 5}):
                sbs96.profile([], path, "GRCh38")
                for n in (100, 1000):
                    records = [
                        {"chrom": "2", "pos": 5 * j + 2, "ref": "C", "alt": "T"}
                        for j in range(n)
                    ]
                    results[f"sbs{n}"] = measure(
                        lambda r=records: sbs96.profile(r, path, "GRCh38"),
                        {"snvs": n, "fastaBytes": path.stat().st_size},
                        40,
                    )
    else:
        raise ValueError(section)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("section", choices=["panel", "pathways", "signatures"])
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = {
        "environment": environment(),
        "section": args.section,
        "results": run(args.section),
    }
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(result, stream, indent=2)
    for name, row in result["results"].items():
        print(name, round(row["medianMs"], 4), row["peakPythonBytes"])
