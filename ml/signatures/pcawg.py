"""PCAWG open WGS validation. No fitting or parsing changes."""
import argparse
import csv
import gzip
import json
import struct
import tarfile
import zlib
from collections import Counter

import numpy as np

from .cli import analyze
from .cosmic_loader import load
from .decomposition import ACTIVE, cosine, fit
from .input_parser import records
from .pcawg_download import CACHE, digest, fetch, prepare_reference
from .sbs96 import LABELS

BUILD = "GRCh37"


def lookup(rows, key, value):
    matches = [row for row in rows if row[key] == value]
    if len(matches) != 1:
        raise ValueError(f"expected one {key} for {value}")
    return matches[0]


def cohort():
    with fetch("pcawg_sample_sheet.tsv").open() as fh:
        metadata = list(csv.DictReader(fh, delimiter="\t"))
    with fetch("PCAWG_sigProfiler_SBS_signatures_in_samples.csv").open() as fh:
        published = list(csv.DictReader(fh))
    seen = set()
    with tarfile.open(fetch("pilot.tgz"), "r|gz") as archive:
        for member in archive:
            if not member.isfile() or not member.name.endswith(".somatic.snv_mnv.vcf.gz"):
                continue
            aliquot = member.name.split("/")[-1].split(".")[0]
            meta = lookup(metadata, "aliquot_id", aliquot)
            specimen = meta["icgc_specimen_id"]
            if (meta["library_strategy"] != "WGS" or not meta["dcc_specimen_type"].startswith("Primary tumour")
                    or meta["donor_wgs_exclusion_white_gray"] != "Whitelist" or specimen in seen):
                raise ValueError("unexpected sample selection")
            seen.add(specimen)
            row = lookup(published, "Sample Names", specimen)
            data = gzip.decompress(archive.extractfile(member).read())
            if b"##reference=ftp://ftp.sanger.ac.uk/pub/project/PanCancer/genome.fa.gz" not in data:
                raise ValueError("unexpected VCF reference")
            path = CACHE / f"sample{len(seen)}.vcf"
            path.write_bytes(data)
            calls = list(records(path, BUILD))
            activity = {k: float(v) for k, v in row.items() if k.startswith("SBS") and float(v)}
            yield {"specimen": specimen, "aliquot": aliquot, "sample": meta["icgc_sample_id"],
                       "project": meta["dcc_project_code"], "tumour": row["Cancer Types"],
                       "member": member.name, "vcfSha256": digest(path), "parsedAlleles": len(calls),
                       "parserErrors": dict(Counter(r["error"] for r in calls if "error" in r)),
                       "publishedCounts": activity}, path
            if len(seen) == 10:
                return
    raise ValueError("incomplete cohort")


def spectra():
    data = fetch("wgs96.prefix").read_bytes()
    name_len, extra_len = struct.unpack_from("<HH", data, 26)
    if data[30:30+name_len] != b"WGS_PCAWG.96.csv":
        raise ValueError("wrong WGS member")
    stream = zlib.decompressobj(-15)
    raw = stream.decompress(data[30+name_len+extra_len:])
    marker, crc, _, size = struct.unpack("<4sIII", stream.unused_data)
    if not stream.eof or marker != b"PK\x07\x08" or crc != zlib.crc32(raw) or size != len(raw):
        raise ValueError("damaged WGS spectrum")
    header, *rows = csv.reader(raw.decode().splitlines())
    labels = [f"{tri[0]}[{change}]{tri[2]}" for change, tri, *_ in rows]
    if len(labels) != 96 or set(labels) != set(LABELS) or any(r[1][1] != r[0][0] for r in rows):
        raise ValueError("invalid SBS96 channels")
    return header, rows, labels


def published_spectrum(table, info):
    header, rows, labels = table
    key = info["tumour"] + "::" + info["specimen"]
    if header.count(key) != 1:
        raise ValueError(f"unmatched spectrum {key}")
    i = header.index(key)
    return {label: int(row[i]) for label, row in zip(labels, rows, strict=True)}


def legacy_profiles():
    with fetch("legacy.csv").open() as fh:
        rows = list(csv.DictReader(fh))
    by_label = {f"{r['SubType'][0]}[{r['Type']}]{r['SubType'][2]}": r for r in rows}
    if len(rows) != 96 or set(by_label) != set(LABELS):
        raise ValueError("invalid historical catalogue")
    profiles = {}
    for key in rows[0]:
        if key.startswith("SBS"):
            v = np.array([float(by_label[k][key]) for k in LABELS])
            if (v < 0).any() or not np.isclose(v.sum(), 1, atol=.005):
                raise ValueError("invalid historical profile")
            profiles[key] = v / v.sum()
    return profiles


def compare(result, activities):
    predicted = {s["signatureId"]: s["exposure"] for s in result["signatures"] if s["exposure"]}
    published = {k: v/sum(activities.values()) for k, v in activities.items()}
    keys = sorted(set(predicted) | set(published))
    vectors = [np.array([weights.get(k, 0.) for k in keys]) for weights in (published, predicted)]
    return {"exposures": predicted, "detected": [k for k, v in predicted.items() if v >= ACTIVE],
                "publishedFractions": published, "labelCosine": cosine(*vectors),
                "differences": {k: predicted.get(k, 0.)-published.get(k, 0.) for k in keys},
                "mutationCount": result["mutationCount"], "warnings": result["qualityWarnings"],
                "reconstruction": result["reconstruction"], "observed": result["sbs96"]}


def run(mode):
    if mode not in ("inventory", "vcf", "spectra"):
        raise ValueError("unknown mode")
    reference = load(BUILD)
    table = spectra() if mode != "inventory" else None
    if table:
        legacy = legacy_profiles()
        current = dict(zip(reference[0], reference[1].T))
    fasta = prepare_reference() if mode == "vcf" else None
    samples = []
    for info, path in cohort():
        if table:
            published = published_spectrum(table, info)
        if mode == "spectra":
            info.update(compare(fit(published, reference), info["publishedCounts"]))
        if fasta:
            result = analyze(path, BUILD, fasta, BUILD, info["specimen"], sequencing_type="WGS")
            audit = result["audit"]
            info["channelL1Difference"] = sum(abs(result["sbs96"][k]-published[k]) for k in LABELS)
            info.update(nonSBS=audit["nonSBSCount"], rejected=audit["rejectedCount"],
                        reasons=dict(Counter(r["error"] for r in audit["rejected"])))
            info.update(compare(result, info["publishedCounts"]))
        if table:
            old = sum(legacy[k]*v for k, v in info["publishedCounts"].items())
            new = np.array([info["reconstruction"]["sbs96"][k] for k in LABELS])
            info["crossCatalogueSpectrumCosine"] = cosine(old, new)
            info["profileCosine"] = {k: cosine(legacy[k], current[k]) if k in current else None
                                     for k in info["publishedCounts"]}
        samples.append(info)
    output = {"mode": mode, "reference": reference[2], "samples": samples}
    (CACHE / f"{mode}.json").write_text(json.dumps(output, indent=2, allow_nan=False))
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["inventory", "vcf", "spectra"])
    for sample in run(parser.parse_args().mode)["samples"]:
        print(sample["specimen"], sample["parsedAlleles"], sample.get("labelCosine"))
