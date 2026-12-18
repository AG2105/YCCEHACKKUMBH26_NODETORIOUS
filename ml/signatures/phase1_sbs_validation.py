"""Replay the public PCAWG pilot and compare frozen SBS fitters on identical spectra."""

import argparse
import csv
import json
from collections import Counter
from itertools import combinations
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .cli import analyze
from .cosmic_loader import load
from .decomposition import cosine, fit
from .pcawg import BUILD, compare, legacy_profiles, lookup, published_spectrum, spectra
from .pcawg_download import CACHE, fetch
from .real_vcf import (
    MAF_EXTENSION_SHA,
    audit_summary,
    differences,
    maf_first_aliquot,
    run,
)
from .sbs96 import LABELS


def native_maf(path, table):
    aliquot, rows = maf_first_aliquot(path)
    with fetch("pcawg_sample_sheet.tsv").open() as file:
        meta = lookup(list(csv.DictReader(file, delimiter="\t")), "aliquot_id", aliquot)
    if meta["library_strategy"] != "WGS":
        raise ValueError("Unexpected library strategy in native PCAWG MAF")
    specimen = meta["icgc_specimen_id"]
    with fetch("PCAWG_sigProfiler_SBS_signatures_in_samples.csv").open() as file:
        activity = lookup(list(csv.DictReader(file)), "Sample Names", specimen)
    published = published_spectrum(
        table, {"tumour": activity["Cancer Types"], "specimen": specimen}
    )
    with TemporaryDirectory() as folder:
        maf = Path(folder) / "native.maf"
        with maf.open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]), delimiter="\t")
            writer.writeheader()
            writer.writerows(rows)
        result = analyze(
            maf, BUILD, CACHE / "genome.fa", BUILD, specimen, sequencing_type="WGS"
        )
    observed = result["sbs96"]
    return {
        "aliquot": aliquot,
        "specimen": specimen,
        "specimenType": meta["dcc_specimen_type"],
        "prefixSHA256": MAF_EXTENSION_SHA,
        "inputRows": len(rows),
        "variantTypes": dict(Counter(row["Variant_Type"] for row in rows)),
        "audit": audit_summary(result),
        "observed": observed,
        "publishedSpectrum": published,
        "channels": differences(observed, published),
        "perChannelComputedMinusPublished": {
            key: observed[key] - published[key] for key in LABELS
        },
    }


def evaluate(maf_path=None):
    report = run()
    reference = load(BUILD)
    ids, matrix, _ = reference
    current = dict(zip(ids, matrix.T, strict=True))
    legacy = legacy_profiles()
    common = {
        key: cosine(legacy[key], current[key])
        for key in sorted(legacy.keys() & current.keys())
    }
    compatible = [key for key, similarity in common.items() if similarity >= 0.99999]
    report["catalogueCompatibility"] = {
        "profileCosines": common,
        "cosineThreshold": 0.99999,
        "compatibleExactIds": compatible,
        "historicalIdsMissingFromCurrent": sorted(legacy.keys() - current.keys()),
        "activePublishedIdsMissingFromCurrent": sorted(
            {
                name
                for sample in report["samples"]
                for name in sample["publishedCounts"]
                if name not in current
            }
        ),
    }
    table = spectra()
    report["nativeMaf"] = (
        native_maf(maf_path, table)
        if maf_path
        else {"status": "BLOCKED", "reason": "No extended MAF prefix provided"}
    )
    methods = {"nnls": {}, "sparse05": {"sparse": True}, "forward": {"select": True}}
    for sample in report["samples"]:
        bound = sample["publishedCounts"]
        published = published_spectrum(table, sample)
        legacy_spectrum = sum(legacy[name] * weight for name, weight in bound.items())
        sample["publishedSpectrum"] = published
        sample["perChannelComputedMinusPublished"] = {
            key: sample["observed"][key] - published[key] for key in LABELS
        }
        sample["fitters"] = {}
        for method, options in methods.items():
            result = fit(sample["observed"], reference, **options)
            fit_published = fit(published, reference, **options)
            compared = compare(result, bound)
            estimates = {
                entry["signatureId"]: entry["exposure"]
                for entry in result["signatures"]
            }
            published_estimates = [
                entry["exposure"] for entry in fit_published["signatures"]
            ]
            published_weights = compared["publishedFractions"]
            a = np.array([estimates.get(key, 0.0) for key in compatible])
            b = np.array([published_weights.get(key, 0.0) for key in compatible])
            sample["fitters"][method] = {
                "modelVersion": result["modelVersion"],
                "reconstructionCosine": result["reconstruction"]["cosineSimilarity"],
                "reconstructionL2": result["reconstruction"]["error"],
                "allExactLabelCosine": compared["labelCosine"],
                "compatibleLabelCosine": cosine(a, b),
                "fitCompatibleFraction": float(a.sum()),
                "publishedCompatibleFraction": float(b.sum()),
                "sameMethodPublishedSpectrumFitCosine": cosine(
                    np.array(list(estimates.values())), np.array(published_estimates)
                ),
                "crossCatalogueReconstructionCosine": cosine(
                    legacy_spectrum,
                    np.array(list(result["reconstruction"]["sbs96"].values())),
                ),
                "exposures": compared["exposures"],
                "warnings": result["qualityWarnings"],
            }
        sample["pairwiseExposureCosines"] = {
            f"{a}/{b}": cosine(
                *(
                    np.array(
                        [sample["fitters"][m]["exposures"].get(key, 0.0) for key in ids]
                    )
                    for m in (a, b)
                )
            )
            for a, b in combinations(methods, 2)
        }
    metrics = (
        "reconstructionCosine",
        "allExactLabelCosine",
        "compatibleLabelCosine",
        "fitCompatibleFraction",
        "publishedCompatibleFraction",
        "sameMethodPublishedSpectrumFitCosine",
        "crossCatalogueReconstructionCosine",
    )
    report["fitterMeans"] = {}
    for method in methods:
        aggregates = {}
        for metric in metrics:
            values = [sample["fitters"][method][metric] for sample in report["samples"]]
            defined = [value for value in values if value is not None]
            aggregates[metric] = {
                "mean": float(np.mean(defined)) if defined else None,
                "n": len(defined),
            }
        report["fitterMeans"][method] = aggregates
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--maf", type=Path)
    args = parser.parse_args()
    result = evaluate(args.maf)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(result, out, allow_nan=False, indent=2)
        out.write("\n")


if __name__ == "__main__":
    main()
