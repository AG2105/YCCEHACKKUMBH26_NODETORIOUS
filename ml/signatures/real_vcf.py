"""PCAWG preprocessing audit. Only the complete verified genome enables fitting."""

import argparse
import csv
import hashlib
import json
import zlib
from collections import Counter
from tempfile import TemporaryDirectory

import numpy as np

from .cli import analyze
from .cosmic_loader import load
from .decomposition import cosine, fit
from .input_parser import records
from .pcawg import BUILD, cohort, compare, legacy_profiles, published_spectrum, spectra
from .pcawg_download import CACHE, ROOT, SOURCES, digest, fetch, prepare_reference
from .sbs96 import LABELS, category

MAF_URL = (
    SOURCES["base"]
    + "consensus_snv_indel/final_consensus_passonly.snv_mnv_indel.icgc.public.maf.gz"
)
MAF_SHA = "c65c90aa81321ed17c9bb77be85b9c88c4463a0be49fd6465e89eb5e2afa5af8"
MAF_EXTENSION_SIZE = 1572864
MAF_EXTENSION_SHA = "0f042aa0dbc930e6dd1d5bc556fc4f9015b1dd067eb0f503d56c3182bf5abca2"


def maf_first_aliquot(path):
    """Read the complete first aliquot from a checksum-pinned MAF prefix."""
    with path.open("rb") as source:
        raw = source.read(MAF_EXTENSION_SIZE)
    if (
        len(raw) != MAF_EXTENSION_SIZE
        or hashlib.sha256(raw).hexdigest() != MAF_EXTENSION_SHA
    ):
        raise ValueError("PCAWG MAF prefix failed checksum verification")
    plain = zlib.decompressobj(31).decompress(raw)
    reader = list(
        csv.DictReader(
            plain[: plain.rfind(b"\n")].decode().splitlines(), delimiter="\t"
        )
    )
    aliquot = reader[0]["Tumor_Sample_Barcode"]
    boundary = next(
        (i for i, row in enumerate(reader) if row["Tumor_Sample_Barcode"] != aliquot),
        None,
    )
    if boundary is None or any(
        row["Tumor_Sample_Barcode"] == aliquot for row in reader[boundary:]
    ):
        raise ValueError("Cannot delimit first MAF aliquot")
    return aliquot, reader[:boundary]


def prefix_sequence():
    # Diagnostic only. Never make a truncated FASTA or pass it to analyze().
    size = 5559880
    with (CACHE / "genome.fa.gz.part").open("rb") as src:
        raw = src.read(size)
    if (
        hashlib.sha256(raw).hexdigest()
        != "52ac51608a9cade559688dbf72763ed76dcf0f4dde1cd6b3a778bf416e10a39b"
    ):
        raise ValueError("Unexpected genome prefix")
    header, sequence = zlib.decompressobj(31).decompress(raw).split(b"\n", 1)
    if (
        not header.startswith(b">1 dna:chromosome chromosome:GRCh37:1:1:249250621:1")
        or b">" in sequence
    ):
        raise ValueError("Expected chromosome 1 prefix")
    return sequence.replace(b"\n", b"").decode().upper()


def partial_check(sequence, calls):
    eligible = [
        r
        for r in calls
        if r["chrom"] == "1" and r["pos"] + len(r["ref"]) - 1 <= len(sequence)
    ]
    return {
        "checked": len(eligible),
        "mismatches": sum(
            sequence[r["pos"] - 1 : r["pos"] - 1 + len(r["ref"])] != r["ref"]
            for r in eligible
        ),
    }


def check_index(fasta=None):
    index = fetch("genome.fa.gz.fai")
    lengths = {}
    offset = 0
    with (fasta or index).open("rb") as stream:
        for line in index.read_text().splitlines():
            name, *fields = line.split()
            length, start, bases, width = map(int, fields)
            if (
                name in lengths
                or start <= offset
                or (bases, width) != ((70, 71) if name == "MT" else (60, 61))
            ):
                raise ValueError("Invalid hs37d5 index")
            if fasta:
                stream.seek(offset)
                header = stream.readline()
                if header.split()[0] != b">" + name.encode() or stream.tell() != start:
                    raise ValueError("FASTA header/offset conflict")
                if name == "1" and b"GRCh37:1:1:249250621" not in header:
                    raise ValueError("Expected GRCh37")
            lengths[name] = length
            offset = start + length + (length + bases - 1) // bases
    if fasta and (
        offset != fasta.stat().st_size
        or digest(index) != digest(CACHE / "genome.fa.fai")
    ):
        raise ValueError("FASTA length or installed index mismatch")
    if lengths.get("1") != 249250621 or "hs37d5" not in lengths or "chr1" in lengths:
        raise ValueError("Unexpected reference assembly or aliases")
    return lengths


def adjacent(calls):
    positions = {(r["chrom"], r["pos"]) for r in calls}
    return [
        r
        for r in calls
        if any((r["chrom"], r["pos"] + d) in positions for d in (-1, 1))
    ]


def differences(observed, published):
    a, b = [np.array([x[k] for k in LABELS]) for x in (observed, published)]
    delta = {k: int(v) for k, v in zip(LABELS, a - b, strict=True) if v}
    return {
        "exact": not delta,
        "delta": delta,
        "l1": sum(map(abs, delta.values())),
        "cosine": cosine(a, b),
    }


def audit_summary(result):
    audit = result["audit"]
    reasons = Counter(r["error"] for r in audit["rejected"])
    return {
        "accepted": audit["acceptedCount"],
        "nonSBS": audit["nonSBSCount"],
        "rejected": audit["rejectedCount"],
        "reasons": dict(reasons),
        "refMismatches": reasons["reference allele mismatch"],
    }


def maf_probe(folder, fasta):
    with (CACHE / "maf.prefix").open("rb") as src:
        raw = src.read(262144)
    if hashlib.sha256(raw).hexdigest() != MAF_SHA:
        raise ValueError("Unverified MAF prefix")
    data = zlib.decompressobj(31).decompress(raw)
    lines = data[: data.rindex(b"\n")].decode().splitlines()
    path = folder / "official.maf"
    path.write_text("\n".join(lines), encoding="utf8")
    rows = list(csv.DictReader(lines, delimiter="\t"))
    calls = list(records(path, BUILD))
    snps = [
        (r, m)
        for r, m in zip(calls, rows, strict=True)
        if m["Variant_Type"] == "SNP" and "error" not in r
    ]
    report = {
        "url": MAF_URL,
        "prefixSHA256": MAF_SHA,
        "bytes": len(raw),
        "aliquot": rows[0]["Tumor_Sample_Barcode"],
        "completeRows": len(rows),
        "parserErrors": dict(Counter(r["error"] for r in calls if "error" in r)),
        "snps": len(snps),
        "contextCenterMismatches": sum(
            m["ref_context"][10].upper() != r["ref"] for r, m in snps
        ),
    }
    if fasta:
        result = analyze(path, BUILD, fasta, BUILD, sequencing_type="WGS")
        report.update(audit_summary(result))
        from_context = dict.fromkeys(LABELS, 0)
        for record, row in snps:
            from_context[category(row["ref_context"][9:12].upper(), record["alt"])] += 1
        report["observed"] = result["sbs96"]
        report["mafContextSpectrum"] = from_context
        report["mafContextSpectrumDifference"] = differences(
            result["sbs96"], from_context
        )
        report["contextChannelMismatches"] = sum(
            category(rows[r["row"] - 1]["ref_context"][9:12].upper(), r["alt"])
            != r["category"]
            for r in result["audit"]["accepted"]
        )
    return report


def replay(path, folder, info, fasta):
    maf = folder / "paired.maf"
    with maf.open("w", newline="") as out:
        writer = csv.writer(out, delimiter="\t")
        writer.writerow(
            [
                "Chromosome",
                "Start_Position",
                "Reference_Allele",
                "Tumor_Seq_Allele2",
                "NCBI_Build",
                "Tumor_Sample_Barcode",
            ]
        )
        for line in path.read_text().splitlines():
            if not line.startswith("#"):
                chrom, pos, _, ref, alt, *_ = line.split("\t")
                writer.writerow([chrom, pos, ref, alt, BUILD, info["aliquot"]])

    def keys(file):
        return [
            (r["chrom"], r["pos"], r["ref"], r["alt"])
            for r in records(file, BUILD)
            if "error" not in r
        ]

    parsed = keys(maf)
    match = keys(path) == parsed and len(parsed) == info["parsedAlleles"]
    report = {"sameParsedAlleles": match}
    if fasta:
        result = analyze(maf, BUILD, fasta, BUILD, sequencing_type="WGS")
        report.update(
            audit_summary(result), sameChannels=result["sbs96"] == info["observed"]
        )
    return report


def complete(info, path, fasta, published, reference, legacy):
    result = analyze(path, BUILD, fasta, BUILD, info["specimen"], sequencing_type="WGS")
    info.update(compare(result, info["publishedCounts"]))
    isolated = Counter(result["sbs96"])
    isolated.subtract(r["category"] for r in adjacent(result["audit"]["accepted"]))
    refit = fit(published, reference)
    weights = []
    for output in (result, refit):
        by_id = {s["signatureId"]: s["exposure"] for s in output["signatures"]}
        weights.append(np.array([by_id.get(k, 0.0) for k in reference[0]]))
    current = dict(zip(reference[0], reference[1].T, strict=True))
    historical = sum(legacy[k] * v for k, v in info["publishedCounts"].items())
    reconstructed = np.array([result["reconstruction"]["sbs96"][k] for k in LABELS])
    info.update(
        audit=audit_summary(result),
        channels=differences(result["sbs96"], published),
        excludingAdjacentDiagnostic=differences(isolated, published),
        refitExposureCosine=cosine(*weights),
        crossCatalogueSpectrumCosine=cosine(historical, reconstructed),
        profileCosine={
            k: cosine(legacy[k], current[k]) if k in current else None
            for k in info["publishedCounts"]
        },
    )


def run(inventory=False):
    fasta = None if inventory else prepare_reference()
    lengths = check_index(fasta)
    table, reference, legacy = spectra(), load(BUILD), legacy_profiles()
    samples = []
    output = {
        "status": "incomplete: FASTA pending" if inventory else "processed",
        "sourcesSHA256": digest(ROOT / "pcawg_sources.json"),
        "assembly": SOURCES["assembly"],
        "indexedContigs": len(lengths),
        "indexVerification": {
            "chr1Length": lengths["1"],
            "hasHs37d5": "hs37d5" in lengths,
            "hasChr1": "chr1" in lengths,
            "faiMD5": digest(CACHE / "genome.fa.gz.fai", "md5"),
        },
        "fastaSHA256": (CACHE / "genome.sha256").read_text() if fasta else None,
        "catalogue": reference[2],
        "samples": samples,
    }
    prefix = prefix_sequence() if inventory else None
    if prefix:
        output["partialChr1Bases"] = len(prefix)
    with TemporaryDirectory(dir=CACHE) as tmp:
        folder = ROOT.joinpath(tmp)
        output["independentMafPrefix"] = maf_probe(folder, fasta)
        for info, path in cohort():
            calls = [r for r in records(path, BUILD) if "error" not in r]
            published = published_spectrum(table, info)
            info.update(
                publishedTotal=sum(published.values()),
                adjacentCalls=len(adjacent(calls)),
                outsideIndex=sum(
                    r["pos"] + len(r["ref"]) - 1 > lengths.get(r["chrom"], 0)
                    for r in calls
                ),
                audit=None,
                channels=None,
            )
            if fasta:
                complete(info, path, fasta, published, reference, legacy)
            else:
                info["partialChr1Ref"] = partial_check(prefix, calls)
            info["vcfDerivedMaf"] = replay(path, folder, info, fasta)
            samples.append(info)
    if fasta:
        output["summary"] = {
            "sampleCount": len(samples),
            "parsedAllelesTotal": sum(s["parsedAlleles"] for s in samples),
            "acceptedTotal": sum(s["audit"]["accepted"] for s in samples),
            "nonSBSTotal": sum(s["audit"]["nonSBS"] for s in samples),
            "rejectedTotal": sum(s["audit"]["rejected"] for s in samples),
            "refMismatchesTotal": sum(s["audit"]["refMismatches"] for s in samples),
            "outsideIndexTotal": sum(s["outsideIndex"] for s in samples),
            "publishedTotal": sum(s["publishedTotal"] for s in samples),
            "adjacentCallsTotal": sum(s["adjacentCalls"] for s in samples),
            "exactChannelMatches": sum(s["channels"]["exact"] for s in samples),
            "exactExcludingAdjacentMatches": sum(
                s["excludingAdjacentDiagnostic"]["exact"] for s in samples
            ),
            "meanChannelCosine": float(
                np.mean([s["channels"]["cosine"] for s in samples])
            ),
            "meanReconstructionCosine": float(
                np.mean([s["reconstruction"]["cosineSimilarity"] for s in samples])
            ),
            "meanExactLabelExposureCosine": float(
                np.mean([s["labelCosine"] for s in samples])
            ),
            "meanRefitExposureCosine": float(
                np.mean([s["refitExposureCosine"] for s in samples])
            ),
            "meanCrossCatalogueSpectrumCosine": float(
                np.mean([s["crossCatalogueSpectrumCosine"] for s in samples])
            ),
        }
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--inventory",
        action="store_true",
        help="Explicitly skip all FASTA-dependent measurements",
    )
    args = parser.parse_args()
    data = run(args.inventory)
    dest = ROOT / (
        "real_vcf_inventory.json" if args.inventory else "real_vcf_validation.json"
    )
    dest.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
    print(data["status"], dest)
