"""Reproduce judge workflow checks using the pinned public PCAWG and METABRIC calls."""

import argparse
import csv
import hashlib
import json
import time
import tracemalloc
from dataclasses import asdict
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from scipy.special import expit

from ml.profiling.benchmark import environment, measure
from ml.signatures.pcawg import lookup
from ml.signatures.pcawg_download import CACHE, fetch
from ml.signatures.real_vcf import MAF_EXTENSION_SHA, maf_first_aliquot

from . import competition_model as model
from . import dataset, maf_inference
from . import tumor_maf as workflow


def write_maf(path, rows):
    with path.open("w", newline="", encoding="utf8") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]), delimiter="\t")
        writer.writeheader()
        writer.writerows(rows)


def public_wgs(path, prefix, options):
    sample, rows = maf_first_aliquot(prefix)
    with fetch("pcawg_sample_sheet.tsv").open() as stream:
        info = lookup(
            list(csv.DictReader(stream, delimiter="\t")), "aliquot_id", sample
        )
    assert info["library_strategy"] == "WGS"
    assert info["donor_wgs_exclusion_white_gray"] == "Whitelist"
    assert "tumour" in info["dcc_specimen_type"].lower()
    write_maf(path, rows)
    evidence = workflow.TumorMetadata(
        sample,
        "PCAWG GRCh37 hs37d5",
        "Pinned PCAWG public consensus, complete first aliquot",
        True,
        "WGS",
        True,
        "PCAWG public consensus MAF annotation",
    )
    result = workflow.analyze_tumor_maf(path, "GRCh37", evidence, options)
    previous = json.loads(
        (
            Path(workflow.sbs96.__file__).parent / "phase1_completion_results.json"
        ).read_text()
    )
    assert (
        result.sbs96_spectrum.data["counts"]
        == previous["realSBS96"]["nativeMaf"]["publishedSpectrum"]
    )
    sigprofiler = previous["realID83"]["sigProfilerCounts"]
    assert result.id83_spectrum.data["counts"] == {
        channel: sigprofiler.get(channel, 0) for channel in workflow.indel.CHANNELS
    }
    assert (
        result.sbs96_activities.status == result.id83_activities.status == "conditional"
    )
    assert result.reactome_enrichment.status == "ok"
    assert result.string_influence.status == "experimental"
    assert result.prediction.status == "prediction_unavailable"
    return evidence, {
        "mafPrefixSHA256": MAF_EXTENSION_SHA,
        "inputRows": result.input_rows,
        "acceptedAlleles": result.accepted_alleles,
        "rejectedAlleles": len(result.rejected_calls),
        "SBS96": {
            "accepted": result.sbs96_spectrum.data["accepted"],
            "channelsMatchingPublished": 96,
            "fitCosine": result.sbs96_activities.data["reconstruction"][
                "cosineSimilarity"
            ],
        },
        "ID83": {
            "accepted": result.id83_spectrum.data["accepted"],
            "channelsMatchingFrozenSigProfiler": 83,
            "fitCosine": result.id83_activities.data["reconstructionCosine"],
        },
        "enrichmentPathways": result.reactome_enrichment.data["testedPathways"],
        "network": result.string_influence.data["observedGraphCoverage"],
        "prediction": result.prediction.status,
        "predictionReasons": result.prediction.reasons,
    }


def public_panel(path, options):
    dataset.prepare()
    partitions, genes, _, _ = dataset.load()
    patient = next(item for item in partitions["test"] if item.genes == {"TP53"})
    write_maf(
        path,
        [
            r
            for r in dataset.rows("data_mutations.txt")
            if r["Tumor_Sample_Barcode"] == patient.sample
        ],
    )
    metadata = workflow.TumorMetadata(
        patient.sample,
        "Pinned cBioPortal METABRIC MAF",
        "Pinned METABRIC panel and sequenced case list",
        True,
        "PANEL",
        True,
        "METABRIC release annotation",
        "breast",
        "primary",
        model.ASSAY,
    )
    context = workflow.AnalysisOptions(
        options.fasta, options.fasta_assembly, pathway_universe=tuple(genes)
    )
    result = workflow.analyze_tumor_maf(path, "GRCh37", metadata, context)
    assert result.reactome_enrichment.status == "ok"
    assert result.sbs96_activities.status == "unavailable"
    assert result.prediction.reasons == ("coverage_evidence_required",)
    return {
        "inputRows": result.input_rows,
        "acceptedAlleles": result.accepted_alleles,
        "enrichmentPathways": result.reactome_enrichment.data["testedPathways"],
        "prediction": result.prediction.status,
        "predictionReasons": result.prediction.reasons,
    }


def predictor_architecture():
    artifact = model.load(model.ARTIFACT, expected_sha256=maf_inference.SHA256)
    params = artifact["model"]
    assert params["kind"] == "tree" and "coefficients" not in params
    assert len(params["trees"]) == 45
    assert all(
        tree["left"] == [1, -1, -1] and tree["right"] == [2, -1, -1]
        for tree in params["trees"]
    )
    vectors = model.features(
        [{"TP53"}, {"PIK3CA", "ALK"}, set(), {"AKT1", "MAP3K1"}],
        artifact["featureSpec"],
        artifact["featureOrder"],
    )
    raw = model.raw_scores(vectors, params)
    for x, expected in zip(vectors, raw, strict=True):
        explanation = maf_inference._explain(
            x.reshape(1, -1), artifact, float(expected)
        )
        scalar = explanation.intercept
        for term in explanation.stumps:
            scalar += term.logit_increment
        assert scalar == expected
        assert expit(scalar + explanation.calibration_offset) == expit(
            explanation.calibrated_logit
        )
    return {
        "artifactSHA256": maf_inference.SHA256,
        "kind": "gradient_boosted_tree_ensemble",
        "stumps": 45,
        "features": len(artifact["featureOrder"]),
        "vectorsWithExactExplanation": len(raw),
        "treeFeatureTypes": sorted(
            {
                artifact["featureOrder"][t["feature"][0]].split(":")[0]
                for t in params["trees"]
            }
        ),
    }


def _clear():
    workflow._pathway_reference.cache_clear()
    workflow.references._cached.cache_clear()
    workflow.string_graph._panel_graph.cache_clear()
    workflow.cosmic_loader._cached.cache_clear()


def benchmark_predictor(folder):
    artifact = model.load(model.ARTIFACT, expected_sha256=maf_inference.SHA256)
    metadata = workflow.TumorMetadata(
        "synthetic-panel",
        "synthetic GRCh37",
        "synthetic panel fixture",
        True,
        "PANEL",
        True,
        "synthetic HGNC annotation",
        "breast",
        "primary",
        model.ASSAY,
        tuple(artifact["featureSpec"]["genes"]),
    )
    path = folder / "synthetic-panel.maf"
    write_maf(
        path,
        [
            {
                "Tumor_Sample_Barcode": metadata.sample_id,
                "NCBI_Build": "GRCh37",
                "Hugo_Symbol": "TP53",
                "Chromosome": "17",
                "Start_Position": "7579472",
                "End_Position": "7579472",
                "Reference_Allele": "G",
                "Tumor_Seq_Allele2": "C",
                "Variant_Classification": "Missense_Mutation",
            }
        ],
    )

    def score():
        result = workflow._prediction(path, "GRCh37", metadata, (), 1)
        assert result.status == "conditional"
        return asdict(result)

    def clear():
        maf_inference._resources.cache_clear()
        model._verified_bytes.cache_clear()
        workflow.references._cached.cache_clear()

    return {
        "applicationCold": measure(score, {"inputRows": 1}, n=3, reset=clear),
        "warm": measure(score, {"inputRows": 1}, n=50),
    }


def benchmark(path, metadata, options):
    def run(times, memory):
        measurements = {}
        peak = 0

        def stage(name, fn):
            nonlocal peak
            if memory:
                baseline, _ = tracemalloc.get_traced_memory()
                tracemalloc.reset_peak()
            start = time.perf_counter_ns()
            output = fn()
            if memory:
                _, absolute = tracemalloc.get_traced_memory()
                peak = max(peak, absolute)
                measurements[name] = max(0, absolute - baseline)
            else:
                times.setdefault(name, []).append(
                    (time.perf_counter_ns() - start) / 1e6
                )
            return output

        start = time.perf_counter_ns()
        workflow._run(path, "GRCh37", metadata, options, stage)
        if memory:
            measurements["end_to_end"] = max(peak, tracemalloc.get_traced_memory()[1])
        else:
            times.setdefault("end_to_end", []).append(
                (time.perf_counter_ns() - start) / 1e6
            )
        return measurements

    output = {}
    for mode, trials in (("applicationCold", 3), ("warm", 8)):
        durations = {}
        for _ in range(trials):
            if mode == "applicationCold":
                _clear()
            run(durations, False)
        if mode == "applicationCold":
            _clear()
        tracemalloc.start()
        try:
            peaks = run({}, True)
        finally:
            tracemalloc.stop()
        output[mode] = {
            "trials": trials,
            "stages": {
                name: {
                    "p50Ms": float(np.median(elapsed)),
                    "p95Ms": float(np.percentile(elapsed, 95)),
                    "peakTracedPythonBytes": peaks[name],
                }
                for name, elapsed in durations.items()
            },
        }
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pcawg-prefix", type=Path, required=True)
    parser.add_argument("--fasta", type=Path, default=CACHE / "genome.fa")
    parser.add_argument("--id-reference", type=Path, required=True)
    args = parser.parse_args()
    with args.fasta.open("rb") as file:
        fasta_hash = hashlib.file_digest(file, "sha256").hexdigest()
    frozen = json.loads(
        (
            Path(workflow.sbs96.__file__).parent / "phase1_completion_results.json"
        ).read_text()
    )
    assert fasta_hash == frozen["realSBS96"]["fastaSHA256"]
    options = workflow.AnalysisOptions(
        args.fasta, "GRCh37", args.id_reference, enable_network=True
    )
    with TemporaryDirectory() as work:
        path = Path(work) / "public.maf"
        meta, wgs = public_wgs(path, args.pcawg_prefix, options)
        report = {
            "environment": environment(),
            "publicPCAWG": wgs,
            "publicMETABRIC": public_panel(Path(work) / "panel.maf", options),
            "predictorArchitecture": predictor_architecture(),
            "benchmark": benchmark(path, meta, options),
            "syntheticSubtypeStageBenchmark": benchmark_predictor(Path(work)),
            "fastaSHA256": fasta_hash,
        }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
