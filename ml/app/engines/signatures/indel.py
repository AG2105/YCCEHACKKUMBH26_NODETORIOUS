"""ID83 for anchored, normalized simple indels. Reject complex replacements."""

from __future__ import annotations

import csv
import hashlib
from pathlib import Path
from typing import TYPE_CHECKING

import numpy as np
from pyfaidx import Fasta
from scipy.optimize import nnls

from ml.signatures.decomposition import cosine, exposure_bootstrap_fields
from ml.signatures.sbs96 import BUILDS

if TYPE_CHECKING:
    from app.schemas.mutation import Mutation

ID_REFERENCE_SHA256 = "0dd53f8f18a7c7d8f631a128300b3f52fecbda99c29bcd3f66df1ed7b9f7579b"

CHANNELS = [
    f"{size}:{op}:{label}:{repeat}"
    for sizes, labels in [([1], "CT"), (range(2, 6), "R")]
    for op in ("Del", "Ins")
    for size in sizes
    for label in labels
    for repeat in range(6)
] + [
    f"{size}:Del:M:{length}"
    for size in range(2, 6)
    for length in range(1, size + (size == 5))
]


def channel(sequence, start, ref, alt):
    """Zero-based start of VCF REF in the reference sequence."""
    if not ref or not alt or ref == alt or set(ref + alt) - set("ACGT") or start < 0:
        raise ValueError("Invalid anchored indel")
    if sequence[start : start + len(ref)] != ref:
        raise ValueError("Reference mismatch")
    while ref and alt and ref[0] == alt[0]:
        ref, alt, start = ref[1:], alt[1:], start + 1
    while ref and alt and ref[-1] == alt[-1]:
        ref, alt = ref[:-1], alt[:-1]
    if ref and alt:
        raise ValueError("Complex replacement")
    motif = ref or alt
    n = len(motif)
    end = start + len(ref)
    repeat = 0
    for step in range(1, 6):
        left = start - step * n
        if left < 0 or sequence[left : left + n] != motif:
            break
        repeat += 1
    for step in range(5 - repeat):
        right = end + step * n
        if sequence[right : right + n] != motif:
            break
        repeat += 1
    if n == 1:
        label = "C" if motif in "CG" else "T"
    else:
        label = "R"
        if ref and not repeat:
            for k in range(min(n - 1, 5), 0, -1):
                if sequence[end : end + k] == ref[:k] or (
                    start >= k and sequence[start - k : start] == ref[-k:]
                ):
                    return f"{min(n, 5)}:Del:M:{k}"
    op = "Del" if ref else "Ins"
    return f"{min(n, 5)}:{op}:{label}:{repeat}"


def decompose(counts, reference, *, build="GRCh37", bootstrap=False):
    """Fit the pinned GRCh37 table separately from SBS96."""
    if build != "GRCh37":
        raise ValueError("No verified COSMIC ID83 reference for the requested assembly")
    if hashlib.sha256(reference).hexdigest() != ID_REFERENCE_SHA256:
        raise ValueError("Unverified ID reference")
    if set(counts) != set(CHANNELS) or any(
        type(v) is not int or v < 0 for v in counts.values()
    ):
        raise ValueError("Require all 83 nonnegative integer counts")
    header, *rows = csv.reader(reference.decode().splitlines(), delimiter="\t")
    if [r[0] for r in rows] != CHANNELS:
        raise ValueError("Unexpected ID83 order")
    matrix = np.array([r[1:] for r in rows], dtype=float)
    matrix /= matrix.sum(0)
    y = np.array([counts[k] for k in CHANNELS], dtype=float)
    weights, error = nnls(matrix, y)
    result = {
        "reference": "COSMIC_v3.6_ID_GRCh37",
        "attributedCounts": dict(zip(header[1:], weights.tolist())),
        "error": float(error),
        "reconstructionCosine": cosine(y, matrix @ weights),
    }
    if bootstrap and y.sum() and weights.sum():
        result.update(exposure_bootstrap_fields(
            y, header[1:], lambda values: nnls(matrix, values)[0], "Non-negative least squares (NNLS)"
        ))
    return result


def catalogue(rows: list[Mutation], genome: Path) -> dict[str, int]:
    counts = dict.fromkeys(CHANNELS, 0)
    if len({(r.sample_id, r.genome_build) for r in rows}) != 1:
        raise ValueError("Require one sample and build")
    seen = set()
    with Fasta(str(genome), as_raw=True, sequence_always_upper=True) as fasta:
        first = "1" if "1" in fasta else "chr1"
        if first not in fasta or len(fasta[first]) != BUILDS[rows[0].genome_build]:
            raise ValueError("Incorrect FASTA build")
        for r in rows:
            chrom = r.chromosome.removeprefix("chr")
            key = chrom if chrom in fasta else "chr" + chrom
            ref, alt = r.reference_allele.upper(), r.alternate_allele.upper()
            identity = key, r.position, ref, alt
            if identity in seen or key not in fasta:
                raise ValueError("Duplicate or missing chromosome")
            seen.add(identity)
            counts[channel(fasta[key], r.position - 1, ref, alt)] += 1
    return counts
