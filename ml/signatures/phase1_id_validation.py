"""Audit existing ID83 extraction against SigProfiler and fit pinned COSMIC ID profiles."""

import argparse
import ast
import csv
import hashlib
import json
import re
import struct
import zlib
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
from app.engines.signatures.indel import CHANNELS, catalogue, channel, decompose
from app.schemas.mutation import Mutation
from scipy.optimize import lsq_linear

from .decomposition import cosine
from .fasta_index import indexed_fasta
from .input_parser import normalize_build, records
from .pcawg import BUILD, lookup
from .pcawg_download import CACHE, fetch
from .real_vcf import MAF_EXTENSION_SHA, MAF_EXTENSION_SIZE, maf_first_aliquot
from .sbs96 import BUILDS

SEED = 326158179
REFERENCE_HASH = "0dd53f8f18a7c7d8f631a128300b3f52fecbda99c29bcd3f66df1ed7b9f7579b"
SIGPROFILER_HASH = "1c33d9e0a6f3c7d7f1b3b55b643b648b39210ecde8848f1305991c7690d5135c"
PUBLISHED_HASH = "afea52b14f8b4d44915fe00b5fdc12d8a37e62adc58dabf208d724d678eb4a1a"
TSB = {ord(base): ("N", base) for base in "ACGTN"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pinned(path, expected):
    raw = path.read_bytes()
    if sha(raw) != expected:
        raise ValueError(f"Checksum mismatch for {path}")
    return raw


class SparseMatrix:
    """The .at interface that the upstream per-chromosome routine writes to."""

    def __init__(self):
        self.at = Counter()


def upstream_classifier(path):
    # Execute only the pinned, unmodified classification function. Plotting,
    # package installation, strand annotation and external downloads are unnecessary.
    source = ast.parse(pinned(path, SIGPROFILER_HASH), filename=str(path))
    function = next(
        node
        for node in source.body
        if isinstance(node, ast.FunctionDef)
        and node.name == "catalogue_generator_INDEL_single"
    )
    namespace = {"re": re}
    exec(  # noqa: S102 - run only the checksum-pinned upstream classifier.
        compile(ast.Module(body=[function], type_ignores=[]), str(path), "exec"),
        namespace,
    )
    return namespace[function.name]


def trusted(classifier, folder, sequence, variants):
    (folder / "1.txt").write_text(sequence, encoding="ascii")
    # Per-allele IDs preserve classification concordance even if two errors cancel in a spectrum.
    lines = [
        (str(i), "1", str(pos), ref, alt) for i, (pos, ref, alt) in enumerate(variants)
    ]
    matrices = {
        name: SparseMatrix() for name in ("ID", "simple", "complete", "tsb", "186")
    }
    result, skipped, total = classifier(
        matrices,
        lines,
        "1",
        "",
        "",
        [],
        "",
        str(folder) + "/",
        "audit",
        "",
        False,
        BUILD,
        {},
        True,
        True,
        False,
        [],
        False,
        False,
        TSB,
        "",
        False,
        False,
        str(folder / "sigprofiler.log"),
    )
    assignments = {
        int(sample): key for (key, sample), count in result["ID"].at.items() if count
    }
    if len(assignments) != total or total + skipped != len(variants):
        raise ValueError("Independent classifier did not account for all variants")
    if variants and not assignments:
        raise ValueError("Independent classifier rejected all submitted variants")
    return assignments


def template(label):
    """Independently construct a padded reference and alleles for each ID83 channel."""
    size, operation, category, band = label.split(":")
    size, band = int(size), int(band)
    if size == 1:
        motif = category
    else:
        length = 6 if size == 5 else size
        motif = "ACGTCA"[:length]
    separator = next(
        base
        for base in "TGCA"
        if base not in (motif[0], motif[-1])
        and (category != "M" or base != motif[band])
    )
    left = separator * 16
    anchor = left[-1]
    lost = motif if operation == "Del" else ""
    gained = motif if operation == "Ins" else ""
    next_bases = motif[:band] if category == "M" else motif * (6 if band == 5 else band)
    return (
        left + lost + next_bases + separator * 16,
        len(left),
        anchor + lost,
        anchor + gained,
    )


def mutation(call, sample):
    return Mutation(
        sample_id=sample,
        genome_build=BUILD,
        chromosome=call["chrom"],
        position=call["pos"],
        end_position=call["pos"] + len(call["ref"]) - 1,
        reference_allele=call["ref"],
        alternate_allele=call["alt"],
    )


def generate_case(folder, labels):
    sequence, variants = [], []
    offset = 0
    for label in labels:
        text, pos, ref, alt = template(label)
        sequence.append(text)
        variants.append((offset + pos, ref, alt))
        offset += len(text)
    text = "".join(sequence)
    fasta = folder / "synthetic.fa"
    fasta.write_text(
        ">1\n" + "\n".join(text[i : i + 60] for i in range(0, len(text), 60)) + "\n",
        encoding="ascii",
    )
    vcf = folder / "synthetic.vcf"
    header = "##fileformat=VCFv4.2\n##reference=GRCh37\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n"
    payload = header + "".join(
        f"1\t{pos}\t.\t{ref}\t{alt}\t.\tPASS\t.\n" for pos, ref, alt in variants
    )
    vcf.write_bytes(payload.encode("ascii"))
    calls = list(records(vcf, BUILD))
    with patch.dict(BUILDS, {BUILD: len(text)}):
        counts = catalogue([mutation(call, "synthetic") for call in calls], fasta)
    return text, variants, counts, sha(vcf.read_bytes())


def id_reference(raw):
    header, *rows = csv.reader(raw.decode().splitlines(), delimiter="\t")
    ids, matrix = header[1:], np.array([row[1:] for row in rows], dtype=float)
    if (
        [row[0] for row in rows] != CHANNELS
        or len(set(ids)) != len(ids)
        or not np.isfinite(matrix).all()
        or (matrix < 0).any()
        or (matrix.sum(axis=0) <= 0).any()
    ):
        raise ValueError("Invalid official ID83 reference")
    matrix /= matrix.sum(axis=0)
    return ids, matrix


def solver_comparison(counts, ids, matrix, fitted):
    y = np.array([counts[key] for key in CHANNELS], dtype=float)
    control = lsq_linear(matrix, y, bounds=(0, np.inf), method="bvls", tol=1e-12)
    if not control.success:
        raise ValueError("Independent bounded least-squares fit did not converge")
    coefficients = np.array([fitted["attributedCounts"][key] for key in ids])
    return {
        "absoluteResidualDifference": float(
            abs(np.linalg.norm(control.fun) - fitted["error"])
        ),
        "maxAbsoluteCoefficientDifference": float(
            np.max(abs(coefficients - control.x))
        ),
    }


def synthetic(classifier, raw, folder):
    ids, matrix = id_reference(raw)
    rng = np.random.default_rng(SEED)
    results = []

    def run_case(labels, case):
        case.mkdir()
        text, variants, counts, checksum = generate_case(case, labels)
        assignments = trusted(classifier, case, text, variants)
        local = [channel(text, pos - 1, ref, alt) for pos, ref, alt in variants]
        if counts != dict.fromkeys(CHANNELS, 0) | Counter(local):
            raise ValueError(
                "Synthetic VCF parser did not agree with per-allele classification"
            )
        mismatch = Counter(
            (truth, local[i], assignments.get(i, "skipped"))
            for i, truth in enumerate(labels)
            if local[i] != truth or assignments.get(i) != truth
        )
        return counts, checksum, [[*keys, number] for keys, number in mismatch.items()]

    _, exhaustive_sha, exhaustive_mismatch = run_case(CHANNELS, folder / "all83")
    for n in (100, 1000, 10000):
        for k in (1, 3, 5):
            for _ in range(4):
                truth = np.zeros(len(ids))
                truth[rng.choice(len(ids), k, replace=False)] = rng.dirichlet(
                    np.ones(k)
                )
                intended = rng.multinomial(n, matrix @ truth)
                labels = [
                    label
                    for label, number in zip(CHANNELS, intended, strict=True)
                    for _ in range(number)
                ]
                counts, checksum, mismatches = run_case(
                    labels, folder / f"case-{len(results):02d}"
                )
                fit = decompose(counts, raw)
                estimate = np.array([fit["attributedCounts"][key] for key in ids])
                estimate /= estimate.sum()
                results.append(
                    {
                        "mutations": n,
                        "complexity": k,
                        "vcfSHA256": checksum,
                        "truth": dict(zip(ids, truth.tolist(), strict=True)),
                        "fitted": dict(zip(ids, estimate.tolist(), strict=True)),
                        "counts": counts,
                        "mismatches": mismatches,
                        "exposureCosine": cosine(truth, estimate),
                        "reconstructionCosine": fit["reconstructionCosine"],
                        "boundedLeastSquaresCheck": solver_comparison(
                            counts, ids, matrix, fit
                        ),
                    }
                )
    invalid = {
        "complexReplacement": ("TTACGTGG", 2, "ACG", "AT"),
        "nonACGT": ("TTACGTGG", 2, "A", "AN"),
        "unanchored": ("TTACGTGG", 2, "A", "-"),
        "wrongReference": ("TTACGTGG", 2, "C", "CA"),
    }
    reasons = {}
    for name, args in invalid.items():
        try:
            channel(*args)
        except ValueError as error:
            reasons[name] = str(error)
        else:
            raise ValueError(f"Expected unsupported case to fail: {name}")
    return {
        "seed": SEED,
        "all83FixtureSHA256": exhaustive_sha,
        "all83Mismatches": exhaustive_mismatch,
        "unsupportedChecks": reasons,
        "samples": results,
    }


def public_id_table(path):
    data = pinned(path, PUBLISHED_HASH)
    raw = zlib.decompress(data[324794:-16], -15)
    marker, crc, packed, size = struct.unpack("<4sIII", data[-16:])
    if (marker, crc, packed, size) != (
        b"PK\x07\x08",
        zlib.crc32(raw),
        len(data) - 324810,
        len(raw),
    ):
        raise ValueError("PCAWG ID83 ZIP member was damaged")
    header, *rows = csv.reader(raw.decode().splitlines())
    channels = {
        f"{size.rstrip('+')}:{op.title()}:{ {'MH': 'M', 'repeats': 'R'}.get(kind, kind) }:{band.rstrip('+')}": tuple(
            map(int, counts)
        )
        for op, kind, size, band, *counts in rows
    }
    if (
        len(rows) != 83
        or set(channels) != set(CHANNELS)
        or len(set(header[4:])) != len(header) - 4
    ):
        raise ValueError("Unexpected PCAWG ID83 matrix")
    return header[4:], channels


def real(classifier, raw, folder, maf_path, published_path):
    aliquot, rows = maf_first_aliquot(maf_path)
    with fetch("pcawg_sample_sheet.tsv").open() as stream:
        meta = lookup(
            list(csv.DictReader(stream, delimiter="\t")), "aliquot_id", aliquot
        )
    if (
        meta["library_strategy"] != "WGS"
        or meta["donor_wgs_exclusion_white_gray"] != "Whitelist"
        or "tumour" not in meta["dcc_specimen_type"].lower()
    ):
        raise ValueError("Unexpected first MAF specimen")
    specimen = meta["icgc_specimen_id"]
    pub_ids, pub_channels = public_id_table(published_path)
    pub_index = next(
        (i for i, key in enumerate(pub_ids) if key.split("::")[-1] == specimen), None
    )
    published = (
        {key: values[pub_index] for key, values in pub_channels.items()}
        if pub_index is not None
        else None
    )
    counts, other_counts, rejected = dict.fromkeys(CHANNELS, 0), Counter(), Counter()
    positions, previous = [], set()
    # Copy padded local reference intervals into an independent test reference.
    # More than seven motif lengths on each side preserve the capped repeat and microhomology bins.
    local_sequence, classifier_inputs = [], []
    offset = 0
    with indexed_fasta(CACHE / "genome.fa") as genome:
        for row in rows:
            kind = row["Variant_Type"]
            if kind not in ("DEL", "INS"):
                continue
            if normalize_build(row.get("NCBI_Build", BUILD)) != BUILD:
                rejected["unsupported or conflicting genomeBuild"] += 1
                continue
            chrom = row["Chromosome"]
            start, end = int(row["Start_position"]), int(row["End_position"])
            ref, alt = row["Reference_Allele"].upper(), row["Tumor_Seq_Allele2"].upper()
            if (kind == "DEL" and (alt != "-" or len(ref) != end - start + 1)) or (
                kind == "INS" and (ref != "-" or end != start + 1)
            ):
                rejected["unsupported MAF coordinates or alleles"] += 1
                continue
            pos = start - int(kind == "DEL")
            if chrom not in genome or pos < 1 or end > len(genome[chrom]):
                rejected["missing contig or outside indexed reference"] += 1
                continue
            seq = genome[chrom]
            anchor = seq[pos - 1 : pos]
            ref = anchor + ref if kind == "DEL" else anchor
            alt = anchor + alt if kind == "INS" else anchor
            key = chrom, pos, ref, alt
            if key in previous:
                rejected["duplicate"] += 1
                continue
            previous.add(key)
            pad = max(128, 8 * max(len(ref), len(alt)))
            left, right = pos - 1 - pad, pos - 1 + len(ref) + pad
            text = (
                "N" * max(0, -left)
                + seq[max(0, left) : right]
                + "N" * max(0, right - len(seq))
            )
            text = "".join(base if base in "ACGT" else "N" for base in text)
            try:
                own = channel(text, pad, ref, alt)
            except ValueError as error:
                rejected[str(error)] += 1
                continue
            counts[own] += 1
            positions.append(
                {
                    "chromosome": chrom,
                    "position": pos,
                    "kind": kind,
                    "localChannel": own,
                }
            )
            local_sequence.append(text)
            classifier_inputs.append((offset + pad + 1, ref, alt))
            offset += len(text)
    assignments = trusted(
        classifier, folder, "".join(local_sequence), classifier_inputs
    )
    for i, position in enumerate(positions):
        position["sigProfilerChannel"] = assignments.get(i)
        other_counts[assignments.get(i, "skipped")] += 1

    def difference(a, b):
        return {key: a.get(key, 0) - b.get(key, 0) for key in CHANNELS}

    method_fit = decompose(counts, raw)
    ids, matrix = id_reference(raw)
    published_reconstruction = [
        decompose({key: values[i] for key, values in pub_channels.items()}, raw)[
            "reconstructionCosine"
        ]
        for i in range(len(pub_ids))
        if any(values[i] for values in pub_channels.values())
    ]
    return {
        "mafPrefixSize": MAF_EXTENSION_SIZE,
        "mafSHA256": MAF_EXTENSION_SHA,
        "aliquot": aliquot,
        "specimen": specimen,
        "specimenType": meta["dcc_specimen_type"],
        "variantTypes": dict(Counter(row["Variant_Type"] for row in rows)),
        "rejected": dict(rejected),
        "localCounts": counts,
        "sigProfilerCounts": dict(other_counts),
        "localMinusSigProfiler": difference(counts, other_counts),
        "publishedCounts": published,
        "localMinusPublished": difference(counts, published) if published else None,
        "positions": positions,
        "fit": method_fit,
        "boundedLeastSquaresCheck": solver_comparison(counts, ids, matrix, method_fit),
        "publishedSpectrumControl": {
            "n": len(published_reconstruction),
            "meanReconstruction": float(np.mean(published_reconstruction)),
            "medianReconstruction": float(np.median(published_reconstruction)),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("real", "synthetic"))
    parser.add_argument("--reference", required=True, type=Path)
    parser.add_argument("--sigprofiler", required=True, type=Path)
    parser.add_argument("--maf", type=Path)
    parser.add_argument("--published-id", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.mode == "real" and (args.maf is None or args.published_id is None):
        parser.error("real mode requires --maf and --published-id")
    raw = pinned(args.reference, REFERENCE_HASH)
    classifier = upstream_classifier(args.sigprofiler)
    with TemporaryDirectory() as scratch:
        folder = Path(scratch)
        result = (
            synthetic(classifier, raw, folder)
            if args.mode == "synthetic"
            else real(classifier, raw, folder, args.maf, args.published_id)
        )
    result.update(
        referenceSHA256=REFERENCE_HASH, sigProfilerSourceSHA256=SIGPROFILER_HASH
    )
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(result, out, allow_nan=False, indent=2)
        out.write("\n")


if __name__ == "__main__":
    main()
