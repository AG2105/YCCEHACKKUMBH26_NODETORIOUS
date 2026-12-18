"""Rebuild the historical holdout and benchmark the live inference stages."""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from contextlib import nullcontext
from dataclasses import asdict
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from ml.profiling.benchmark import environment, measure

from . import competition_model as model
from . import dataset
from . import maf_inference as live


def historical(folder, reference_bases=None):
    partitions, genes, pathways, _ = dataset.load()
    samples = partitions["test"]
    reference = json.loads(
        Path(__file__).with_name("competition_evaluation.json").read_text()
    )
    split = hashlib.sha256(
        "\n".join(sorted(p.patient for p in samples)).encode()
    ).hexdigest()
    assert split == reference["splits"]["test"]["idSHA256"]
    artifact, approved, aliases = live._resources()
    assert split == artifact["splitFingerprints"]["test"]["idSHA256"]
    assert list(artifact["featureSpec"]["genes"]) == genes
    assert {
        p: list(v) for p, v in artifact["featureSpec"]["pathways"].items()
    } == pathways
    old = model.features(
        [p.genes for p in samples],
        {"genes": genes, "pathways": pathways},
        artifact["featureOrder"],
    )
    rows = defaultdict(list)
    for row in dataset.rows("data_mutations.txt"):
        rows[row["Tumor_Sample_Barcode"]].append(row)
    path = folder / "historical.maf"
    probabilities = []
    row_count = 0
    qualifying_variants = 0
    no_features = 0
    reference_checks = 0

    def check_bases(chrom, start, end):
        nonlocal reference_checks
        reference_checks += 1
        return reference_bases(chrom, start, end)

    for patient, expected in zip(samples, old, strict=True):
        sample_rows = rows[patient.sample]
        with path.open("w", newline="", encoding="utf8") as file:
            writer = csv.DictWriter(
                file,
                fieldnames=sorted(
                    set(sample_rows[0]) if sample_rows else live.REQUIRED
                ),
                delimiter="\t",
            )
            writer.writeheader()
            writer.writerows(sample_rows)
        counts = live._collect(
            live._maf_rows(path, patient.sample),
            artifact,
            approved,
            aliases,
            reference_bases=check_bases if reference_bases is not None else None,
        )
        assert frozenset(counts[5]) == patient.genes
        x = live._build_features(counts[5], artifact)
        np.testing.assert_array_equal(x[0].view(np.uint64), expected.view(np.uint64))
        raw, probability = live._predict(x, artifact)
        assert (
            float(live.expit(live._explain(x, artifact, raw).calibrated_logit))
            == probability
        )
        probabilities.append(probability)
        row_count += counts[0]
        qualifying_variants += counts[4]
        no_features += not counts[5]
    expected_probabilities = reference["testProbabilities"]["mutationORA"]
    np.testing.assert_allclose(
        probabilities, expected_probabilities, atol=1e-12, rtol=0
    )
    return {
        "status": "passed_against_recomputed_training_pipeline",
        "frozenFeatureTableParity": "blocked_no_frozen_phase3_feature_table_found",
        "specimens": len(samples),
        "featuresPerSpecimen": len(artifact["featureOrder"]),
        "bitIdenticalFeatureValues": old.size,
        "rawRows": row_count,
        "qualifyingVariants": qualifying_variants,
        "zeroFeatureSpecimens": no_features,
        "probabilityAbsoluteTolerance": 1e-12,
        "referenceAlleleAudit": {
            "referenceAllelesChecked": reference_checks,
            "referenceMismatches": 0,
            "insertionsWithoutReferenceAllele": row_count - reference_checks,
        }
        if reference_bases is not None
        else None,
        "maxProbabilityAbsoluteError": float(
            np.max(np.abs(np.array(probabilities) - expected_probabilities))
        ),
    }


def benchmark():
    def reset():
        live._resources.cache_clear()
        model._verified_bytes.cache_clear()
        live.references._cached.cache_clear()

    def load():
        artifact, approved, _ = live._resources()
        return len(artifact["featureOrder"]), len(approved)

    cold = measure(load, {"artifact": model.ARTIFACT.name}, n=20, reset=reset)
    artifact, _, _ = live._resources()
    genes = ("TP53", "PIK3CA")
    x = live._build_features(genes, artifact)
    raw, _ = live._predict(x, artifact)
    return {
        "coldResources": cold,
        "warmFeatureGeneration": measure(
            lambda: live._build_features(genes, artifact), {"genes": len(genes)}
        ),
        "warmPrediction": measure(
            lambda: live._predict(x, artifact), {"features": x.size}
        ),
        "warmExplanation": measure(
            lambda: asdict(live._explain(x, artifact, raw)), {"stumps": 45}
        ),
    }


def external_smoke(path):
    sha256 = hashlib.sha256(path.read_bytes()).hexdigest()
    if sha256 != "d102b071a052265b6f8ad7947bad1d58d3e3036fd17d6b274f7ea09a376cd6a0":
        raise ValueError("Unexpected maftools TCGA-LAML example checksum")
    opener = live.gzip.open if path.name.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8-sig", newline="") as stream:
        reader = live.maf_table(stream)
        first = next(reader)
        barcode = first["Tumor_Sample_Barcode"]
    metadata = live.SampleEvidence(
        barcode,
        "TCGA-LAML",
        first.get("NCBI_Build") or "unknown",
        "blood",
        "primary",
        False,
        False,
        (),
        "maftools package example",
        "TCGA-LAML public example",
    )
    try:
        sum(1 for _ in live._maf_rows(path, barcode))
    except live.Incompatibility as exc:
        assert exc.code == "invalid_header"
        missing_columns = exc.details["missing_columns"]
    else:
        raise AssertionError("Expected source example to omit required model metadata")
    try:
        live.infer_maf(path, evidence=metadata, sample_id=barcode)
    except live.Incompatibility as exc:
        assert exc.code == "unsupported_assay"
        return {
            "status": "passed_rejected_incompatible_assay",
            "code": exc.code,
            "missingColumns": missing_columns,
            "sha256": sha256,
        }
    raise AssertionError("Incompatible external MAF was scored")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--external-maf", type=Path, help="Unmodified maftools TCGA-LAML example"
    )
    parser.add_argument(
        "--reference-fasta", type=Path, help="Existing indexed GRCh37 FASTA"
    )
    args = parser.parse_args()
    source = (
        live._indexed_reference(args.reference_fasta)
        if args.reference_fasta
        else nullcontext()
    )
    with TemporaryDirectory() as directory, source as bases:
        print(
            json.dumps(
                {
                    "environment": environment(),
                    "historicalReplay": historical(Path(directory), bases),
                    "externalSmoke": external_smoke(args.external_maf)
                    if args.external_maf
                    else {"status": "not_run_no_external_file"},
                    "benchmark": benchmark(),
                },
                indent=2,
                allow_nan=False,
            )
        )


if __name__ == "__main__":
    main()
