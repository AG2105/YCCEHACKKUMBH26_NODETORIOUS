"""Reproduce the MED-03 audit from the repository root. See STEP2_INDEPENDENT_VALIDATION.md."""

import argparse
import hashlib
import importlib
import io
import itertools
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from time import perf_counter
from unittest.mock import patch

import numpy as np
from pyfaidx import Fasta

from ml.profiling import benchmark as profiling
from ml.signatures.benchmark import identification
from ml.signatures.cosmic_loader import load, location
from ml.signatures.decomposition import fit
from ml.signatures.input_parser import records
from ml.signatures.sbs96 import LABELS, profile

BASELINE = "fa57edd9c0e721bc94d769abafa62f480a724707"
BUILD = "GRCh37"
SEED = 4285913713
BOOTSTRAP_SEED = 392617
STRATA = tuple(itertools.product((100, 1000, 10000), (1, 3, 5)))
METHODS = ("nnls", "sparse05", "forward")
BASES = "ACGT"
TRIPLETS = tuple(map("".join, itertools.product(BASES, repeat=3)))
COMPLEMENT = str.maketrans("ACGT", "TGCA")
WINDOWS = 128
WINDOW_SIZE = 262144


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args])


def unpack_baseline(work):
    checkout = work / "frozen_step2_baseline"
    checkout.mkdir()
    archive = git("archive", BASELINE, "ml/signatures", "reference/signatures")
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        tar.extractall(checkout, filter="data")
    for build in ("GRCh37", "GRCh38"):
        path = location(build)
        shutil.copyfile(path, checkout / "reference/signatures" / path.name)
    sys.path.insert(0, str(work))
    return checkout, importlib.import_module(
        "frozen_step2_baseline.ml.signatures.decomposition"
    ).fit


def sample_metrics(truth, result, ids):
    by_name = {
        entry["signatureId"]: entry["exposure"] for entry in result["signatures"]
    }
    if set(by_name) != set(ids) or len(result["signatures"]) != len(ids):
        raise ValueError("Candidate IDs changed")
    estimate = np.array([by_name[name] for name in ids])
    denominator = np.linalg.norm(truth) * np.linalg.norm(estimate)
    return {
        "cosine": float(np.clip(truth @ estimate / denominator, 0, 1))
        if denominator
        else 0.0,
        "undefinedExposureCosine": not bool(denominator),
        "reconstruction": result["reconstruction"]["cosineSimilarity"],
        "identification": identification(truth, estimate),
        "estimated": {name: value for name, value in by_name.items() if value},
    }


def summarize(rows):
    rng = np.random.default_rng(BOOTSTRAP_SEED)
    strata = {}
    for row in rows:
        key = row["count"], row["complexity"], row.get("design")
        strata.setdefault(key, []).append(row)
    draws = [
        rng.integers(len(group), size=(10000, len(group))) for group in strata.values()
    ]
    scores = {}
    resampled = {}
    for method in METHODS:
        outcomes = [row["methods"][method] for row in rows]
        values = np.array([outcome["cosine"] for outcome in outcomes])
        bootstrap = sum(
            np.array([row["methods"][method]["cosine"] for row in group])[draw].sum(
                axis=1
            )
            for group, draw in zip(strata.values(), draws, strict=True)
        ) / len(rows)
        resampled[method] = bootstrap
        scores[method] = {
            "n": len(rows),
            "mean": float(values.mean()),
            "median": float(np.median(values)),
            "minimum": float(values.min()),
            "sampleSD": float(values.std(ddof=1)),
            "meanCI95": np.quantile(bootstrap, [0.025, 0.975]).tolist(),
            "fractionAtLeast090": float((values >= 0.9).mean()),
            "zeros": int((values == 0).sum()),
            "undefinedExposureCosines": sum(
                row["undefinedExposureCosine"] for row in outcomes
            ),
            "meanReconstruction": float(
                np.mean([row["reconstruction"] for row in outcomes])
            ),
            **{
                name: float(np.mean([row["identification"][name] for row in outcomes]))
                for name in ("precision", "recall", "falsePositiveExposure")
            },
        }
    return {
        "methods": scores,
        "pairedForwardMinusBaseline": {
            method: {
                "mean": scores["forward"]["mean"] - scores[method]["mean"],
                "meanCI95": np.quantile(
                    resampled["forward"] - resampled[method], [0.025, 0.975]
                ).tolist(),
            }
            for method in METHODS[:2]
        },
    }


def group_report(rows):
    return {
        "summary": summarize(rows),
        "groups": {
            f"{n}/{k}": summarize(
                [r for r in rows if (r["count"], r["complexity"]) == (n, k)]
            )
            for n, k in STRATA
        },
        "byCount": {
            n: summarize([r for r in rows if r["count"] == n])
            for n in sorted({r["count"] for r in rows})
        },
        "byDesign": {
            design: summarize([r for r in rows if r.get("design") == design])
            for design in sorted({r["design"] for r in rows if "design" in r})
        },
        "samples": rows,
    }


def documented_benchmark(checkout, output, seed, option):
    subprocess.run(
        [
            sys.executable,
            "-B",
            "-m",
            "ml.signatures.cli",
            "benchmark",
            "--genome-build",
            "GRCh38",
            "--seed",
            str(seed),
            "--output",
            str(output),
            *option,
        ],
        cwd=checkout,
        check=True,
    )
    return json.loads(output.read_bytes())


def replay(checkout, work):
    root = Path.cwd()

    def run(label, seed, cwd=root, option=()):
        return documented_benchmark(cwd, work / f"{label}-{seed}.json", seed, option)

    old = {
        "nnls": run("old-nnls", 42, checkout),
        "sparse05": run("old-sparse", 42, checkout, ("--sparse",)),
    }
    current = {
        "nnls": run("nnls", 42),
        "sparse05": run("sparse", 42, option=("--sparse",)),
        "forward": run("forward", 42, option=("--select",)),
    }
    saved = json.loads(git("show", "HEAD:benchmark.json"))
    keys = ("sampleId", "count", "complexity", "true", "observed")
    saved_inputs = [tuple(row[key] for key in keys) for row in saved["samples"]]
    if len(saved_inputs) != 180:
        raise ValueError("Original sample count changed")
    if any(
        [tuple(row[key] for key in keys) for row in output["samples"]] != saved_inputs
        for output in [*old.values(), *current.values()]
    ):
        raise ValueError("Original samples changed")

    def paired_rows(outputs):
        ids = list(outputs["nnls"]["samples"][0]["true"])
        rows = []
        for sample_group in zip(*(outputs[m]["samples"] for m in METHODS), strict=True):
            first = sample_group[0]
            if any(any(first[key] != row[key] for key in keys) for row in sample_group):
                raise ValueError("Methods used different inputs")
            row = {key: first[key] for key in keys}
            row["true"] = {key: value for key, value in row["true"].items() if value}
            truth = np.array([first["true"][name] for name in ids])
            row["methods"] = {}
            for method, sample in zip(METHODS, sample_group, strict=True):
                result = {
                    "signatures": [
                        {"signatureId": name, "exposure": value}
                        for name, value in sample["estimated"].items()
                    ],
                    "reconstruction": {"cosineSimilarity": sample["reconstruction"]},
                }
                scored = sample_metrics(truth, result, ids)
                if not np.isclose(
                    scored["cosine"], sample["cosine"], atol=1e-14, rtol=0
                ):
                    raise ValueError(
                        "CLI exposure score failed independent calculation"
                    )
                row["methods"][method] = scored
            rows.append(row)
        return rows

    other = {}
    for seed in (731, 2026, 9901):
        other[seed] = {
            method: run(method, seed, option=option)
            for method, option in zip(
                METHODS, ((), ("--sparse",), ("--select",)), strict=True
            )
        }
    return {
        "savedBenchmarkSHA256": hashlib.sha256(
            git("show", "HEAD:benchmark.json")
        ).hexdigest(),
        "originalInputsMatch": True,
        "frozenAndCurrentEstimatesExactlyEqual": {
            method: old[method]["samples"] == current[method]["samples"]
            for method in old
        },
        "savedAndCurrentNNLSSamplesExactlyEqual": saved["samples"]
        == current["nnls"]["samples"],
        "original": group_report(paired_rows({**old, "forward": current["forward"]})),
        "additionalDocumentedSeeds": {
            seed: group_report(paired_rows(outputs)) for seed, outputs in other.items()
        },
    }


def position_pools(fasta, rng):
    chunks = {tri: [] for tri in TRIPLETS}
    codes = np.full(256, 4, dtype=np.uint8)
    codes[list(b"ACGT")] = range(4)
    with Fasta(
        str(fasta), as_raw=True, sequence_always_upper=True, rebuild=False
    ) as reference:
        chrom = reference["1"] if "1" in reference else reference["chr1"]
        windows = np.sort(rng.choice(len(chrom) // WINDOW_SIZE, WINDOWS, replace=False))
        for window in windows:
            offset = int(window) * WINDOW_SIZE
            bases = codes[
                np.frombuffer(
                    chrom[offset : offset + WINDOW_SIZE].encode("ascii"), dtype=np.uint8
                )
            ]
            tri = bases[:-2] * 16 + bases[1:-1] * 4 + bases[2:]
            valid = (bases[:-2] < 4) & (bases[1:-1] < 4) & (bases[2:] < 4)
            tri[~valid] = 255
            for code, name in enumerate(TRIPLETS):
                chunks[name].append(
                    np.flatnonzero(tri == code).astype(np.uint32) + offset + 2
                )
    return {
        name: np.concatenate(parts) for name, parts in chunks.items()
    }, windows.tolist()


def compatible_sites(channels, pools):
    sites = []
    for channel in channels:
        left, _, ref, _, alt, _, right = channel
        tri = left + ref + right
        reverse = tri.translate(COMPLEMENT)[::-1]
        sites.append(
            (np.concatenate((pools[tri], pools[reverse])), len(pools[tri]), ref, alt)
        )
    return sites


def write_vcf(path, wanted, channels, sites, rng):
    used = set()
    variants = []
    for channel, need, (positions, split, ref, alt) in zip(
        channels, wanted, sites, strict=True
    ):
        if need > len(positions):
            raise ValueError("Insufficient compatible reference contexts")
        missing = int(need)
        for _ in range(20 if need else 0):
            for index in rng.choice(
                len(positions), min(len(positions), missing + 24), replace=False
            ):
                pos = int(positions[index])
                if any(neighbor in used for neighbor in (pos - 1, pos, pos + 1)):
                    continue
                used.add(pos)
                r, a = (
                    (ref, alt)
                    if index < split
                    else (ref.translate(COMPLEMENT), alt.translate(COMPLEMENT))
                )
                variants.append((pos, r, a, channel))
                missing -= 1
                if not missing:
                    break
            if not missing:
                break
        if missing:
            raise ValueError(
                f"Unable to place {missing} non-overlapping variants for {channel}"
            )
    variants.sort()
    header = (
        "##fileformat=VCFv4.2\n##reference=GRCh37\n##sequencingType=WGS\n"
        "##contig=<ID=1,length=249250621>\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n"
    )
    path.write_bytes(
        (
            header
            + "".join(
                f"1\t{pos}\t.\t{ref}\t{alt}\t.\tPASS\t.\n"
                for pos, ref, alt, _ in variants
            )
        ).encode("ascii")
    )
    return variants


def held_out(fasta, frozen_fit, work):
    independent = np.random.SeedSequence(SEED).spawn(3)
    generation, placement, opportunities = map(np.random.default_rng, independent)
    reference = load(BUILD)
    ids, matrix, metadata = reference
    profiles = matrix / np.linalg.norm(matrix, axis=0)
    similarity = profiles.T @ profiles
    np.fill_diagonal(similarity, -1.0)
    nearest = np.argsort(-similarity, axis=1, kind="stable")
    eligible = np.flatnonzero(similarity.max(axis=1) >= 0.90)
    # Verify labels independently of the generator's iteration order and production normalizer.
    channels = [
        f"{l}[{ref}>{alt}]{r}"
        for ref in "CT"
        for alt in BASES
        if ref != alt
        for l in BASES
        for r in BASES
    ]
    if channels != LABELS:
        raise ValueError("Canonical SBS96 order mismatch")
    pools, windows = position_pools(fasta, opportunities)
    sites = compatible_sites(channels, pools)
    rows = []
    vcf_dir = work / "heldout-vcfs"
    vcf_dir.mkdir()
    for n, k in STRATA:
        for repetition in range(20):
            difficult = repetition % 2 == 1
            if difficult:
                anchor = int(generation.choice(eligible))
                picked = [anchor, *nearest[anchor, : k - 1]]
            else:
                picked = generation.choice(len(ids), k, replace=False).tolist()
            truth = np.zeros(len(ids))
            truth[picked] = generation.dirichlet(np.ones(k))
            expected = matrix @ truth
            wanted = generation.multinomial(n, expected)
            sample = f"audit-{len(rows) + 1:03d}.vcf"
            vcf = vcf_dir / sample
            variants = write_vcf(vcf, wanted, channels, sites, placement)
            context = {}
            start = perf_counter()
            counts, audit = profile(records(vcf, BUILD, context), fasta, BUILD)
            parser_seconds = perf_counter() - start
            if (
                list(counts.values()) != wanted.tolist()
                or context != {"sequencingType": "WGS"}
                or audit["acceptedCount"] != n
                or audit["rejectedCount"]
                or audit["nonSBSCount"]
                or [r["category"] for r in audit["accepted"]]
                != [variant[3] for variant in variants]
            ):
                raise ValueError(f"VCF/FASTA round-trip failed for {sample}")
            start = perf_counter()
            forward = fit(counts, reference, select=True)
            forward_ms = 1000 * (perf_counter() - start)
            if len(rows) in (0, 179):
                repeat_counts, repeat_audit = profile(
                    records(vcf, BUILD, {}), fasta, BUILD
                )
                if (repeat_counts, repeat_audit) != (counts, audit) or fit(
                    repeat_counts, reference, select=True
                ) != forward:
                    raise ValueError("Determinism check failed")
            rows.append(
                {
                    "sampleId": sample,
                    "count": n,
                    "complexity": k,
                    "design": "nearest-neighbor"
                    if difficult
                    else "full-catalogue-random",
                    "maxPairProfileCosine": max(
                        (
                            float(similarity[i, j])
                            for i, j in itertools.combinations(picked, 2)
                        ),
                        default=None,
                    ),
                    "nearestNonselfAnchorCosine": float(similarity[picked[0]].max()),
                    "true": {ids[i]: float(truth[i]) for i in picked},
                    "observed": list(counts.values()),
                    "expectedSpectrumCosine": float(
                        expected
                        @ wanted
                        / (np.linalg.norm(expected) * np.linalg.norm(wanted))
                    ),
                    "vcfSHA256": checksum(vcf),
                    "reverseOrientations": sum(r in "AG" for _, r, _, _ in variants),
                    "accepted": audit["acceptedCount"],
                    "rejected": audit["rejectedCount"],
                    "nonSBS": audit["nonSBSCount"],
                    "parserSeconds": parser_seconds,
                    "forwardFitMs": forward_ms,
                    "methods": {
                        method: sample_metrics(truth, result, ids)
                        for method, result in zip(
                            METHODS,
                            (
                                frozen_fit(counts, reference),
                                frozen_fit(counts, reference, sparse=True),
                                forward,
                            ),
                            strict=True,
                        )
                    },
                }
            )
        print(f"Completed held-out stratum {n}/{k}", flush=True)
    return {
        "seed": SEED,
        "reference": metadata,
        "signatureIds": ids,
        "labelOrder": channels,
        "fastaSHA256": checksum(fasta),
        "fastaIndexSHA256": checksum(Path(str(fasta) + ".fai")),
        "referenceTripletOpportunityCounts": {
            name: len(values) for name, values in pools.items()
        },
        "windows": windows,
        "windowSize": WINDOW_SIZE,
        "datasetManifestSHA256": hashlib.sha256(
            "".join(r["vcfSHA256"] + "\n" for r in rows).encode()
        ).hexdigest(),
        **group_report(rows),
    }


def profile_replay(mode, frozen_fit):
    if mode == "profile-frozen":
        prefix = "frozen_step2_baseline.ml.signatures."
        frozen_loader = importlib.import_module(prefix + "cosmic_loader")
        frozen_counter = importlib.import_module(prefix + "sbs96")
        with patch.multiple(
            profiling, cosmic_loader=frozen_loader, sbs96=frozen_counter, fit=frozen_fit
        ):
            return {"results": profiling.run("signatures")}
    results = profiling.run("signatures")
    reference = load("GRCh38")
    ids, matrix, _ = reference
    prob = matrix[:, [ids.index(name) for name in ("SBS1", "SBS2", "SBS3")]].mean(
        axis=1
    )
    counts = dict(
        zip(
            LABELS,
            np.random.default_rng(42).multinomial(1000, prob).tolist(),
            strict=True,
        )
    )
    for method, option in (
        ("sparse05", {"sparse": True}),
        ("forward", {"select": True}),
    ):
        results[method] = profiling.measure(
            lambda flags=option: fit(counts, reference, **flags),
            results["nnls"]["input"],
        )
    return {"results": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "mode", choices=("replay", "held-out", "profile-frozen", "profile-current")
    )
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--fasta", type=Path, default=Path("ml/signatures/pcawg_cache/genome.fa")
    )
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Output already exists")
    started = perf_counter()
    with tempfile.TemporaryDirectory(prefix="med03-audit-") as scratch:
        work = Path(scratch)
        checkout, frozen_fit = unpack_baseline(work)
        if args.mode == "replay":
            report = replay(checkout, work)
        elif args.mode == "held-out":
            report = held_out(args.fasta, frozen_fit, work)
        else:
            report = profile_replay(args.mode, frozen_fit)
    result = {
        "mode": args.mode,
        "baselineCommit": BASELINE,
        "head": git("rev-parse", "HEAD").decode().strip(),
        "bootstrapSeed": BOOTSTRAP_SEED,
        "runtimeSeconds": perf_counter() - started,
        "environment": profiling.environment(),
        **report,
    }
    with args.output.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write("\n")


if __name__ == "__main__":
    main()
