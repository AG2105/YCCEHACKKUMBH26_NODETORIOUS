import csv
import json
import re

from .sbs96 import BUILDS, DNA

BUILD_ALIASES = {
    "37": "GRCh37",
    "b37": "GRCh37",
    "g1k_v37": "GRCh37",
    "grch37": "GRCh37",
    "grch37-lite": "GRCh37",
    "hg19": "GRCh37",
    "hs37d5": "GRCh37",
    "ncbi37": "GRCh37",
    "38": "GRCh38",
    "b38": "GRCh38",
    "grch38": "GRCh38",
    "grch38.d1.vd1": "GRCh38",
    "hg38": "GRCh38",
    "hs38": "GRCh38",
    "hs38dh": "GRCh38",
    "ncbi38": "GRCh38",
}
HEADER_BUILD_RE = re.compile(
    r"(?<![A-Za-z0-9])(GRCh\d+(?:\.p\d+)?|hg\d+|hs37d5|hs38(?:dh)?|b37|b38|NCBI\d+|g1k_v37|GRCh37-lite|GRCh38\.d1\.vd1)(?![A-Za-z0-9])",
    re.IGNORECASE,
)


def normalize_build(name):
    cleaned = re.sub(r"\.p\d+$", "", str(name).strip(), flags=re.IGNORECASE)
    return BUILD_ALIASES.get(cleaned.lower(), cleaned)


def check_context(value, context):
    if value is not None:
        if str(value).upper() != "WGS":
            raise ValueError("Only WGS is supported by the genome opportunity matrix")
        context["sequencingType"] = "WGS"


def maf_table(file):
    """Read a standard tab-delimited MAF while retaining source annotations."""
    return csv.DictReader(
        (line for line in file if not line.startswith("#")), delimiter="\t"
    )


def maf_alleles(row):
    ref = row.get("Reference_Allele")
    alt = row.get("Tumor_Seq_Allele2")
    first = row.get("Tumor_Seq_Allele1")
    if first and first not in (ref, alt, "."):
        alt = [first, alt] if alt and alt not in (ref, ".") else first
    return ref, alt


def valid_alleles(ref, alt):
    return ref != alt and all(
        a == "-" or (a and not set(a) - set(DNA)) for a in (ref, alt)
    )


def rows(file, fmt, build, context):
    if fmt == ".json":
        data = json.load(file)
        if isinstance(data, dict) and "mutations" in data:
            check_context(data.get("sequencingType"), context)
            metadata = data.get("sampleMetadata", [])
            if not isinstance(metadata, list) or len(metadata) > 1:
                raise ValueError("expected single-sample metadata")
            for sample in metadata:
                if (
                    not isinstance(sample, dict)
                    or sample.get("genomeBuild", build) != build
                ):
                    raise ValueError("sample metadata build conflict")
                check_context(sample.get("sequencingType"), context)
                context["sampleId"] = sample.get("sampleId")
            if data.get("genomeBuild", build) != build:
                raise ValueError("JSON genomeBuild conflict")
            data = data["mutations"]
        if isinstance(data, dict):
            data = [data]
        if not isinstance(data, list):
            raise ValueError("expected mutation list")
        yield from data
    elif fmt == ".vcf":
        for line in file:
            if line.lower().startswith("##sequencingtype="):
                check_context(line.split("=", 1)[1].strip(), context)
            if line.startswith("#CHROM\t") and len(line.rstrip().split("\t")) > 10:
                raise ValueError("multiple samples: split the VCF first")
            if line.startswith(("##reference=", "##contig=", "##assembly=")):
                for name in HEADER_BUILD_RE.findall(line):
                    if normalize_build(name) != build:
                        raise ValueError("VCF reference conflict")
                if "PanCancer/genome.fa.gz" in line and build != "GRCh37":
                    raise ValueError("VCF reference conflict")
                if line.startswith("##contig=<"):
                    contig = re.search(r"(?:^|[<,])ID=([^,>]+)", line)
                    length = re.search(r",length=(\d+)(?:[,>]|$)", line)
                    if (
                        contig
                        and length
                        and contig.group(1) in ("1", "chr1")
                        and int(length.group(1)) != BUILDS[build]
                    ):
                        raise ValueError("VCF reference conflict")
            if line.startswith("#") or not line.strip():
                continue
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) < 8:
                yield {
                    "error": "truncated VCF row",
                    "mutationId": fields[2] if len(fields) > 2 else None,
                }
                continue
            yield dict(
                zip(
                    (
                        "chromosome",
                        "position",
                        "mutationId",
                        "referenceAllele",
                        "alternateAllele",
                    ),
                    fields,
                )
            )
    elif fmt == ".maf":
        for row in maf_table(file):
            check_context(
                row.get("sequencingType") or row.get("Sequencing_Type"), context
            )
            yield maf_record(row, build)
    else:
        raise ValueError("expected .json, .vcf or .maf")


def maf_record(row, build):
    """Preserve the existing MAF allele-field mapping."""
    ref, alt = maf_alleles(row)
    return {
        "chromosome": row.get("Chromosome"),
        "position": row.get("Start_Position") or row.get("Start_position"),
        "referenceAllele": ref,
        "alternateAllele": alt,
        "gene": row.get("Hugo_Symbol"),
        "mutationId": row.get("mutationId")
        or row.get("Mutation_ID")
        or row.get("dbSNP_RS"),
        "genomeBuild": row.get("NCBI_Build", build),
        "sampleId": row.get("Tumor_Sample_Barcode"),
    }


def records(path, build, context=None):
    context = {} if context is None else context
    samples = set()
    with path.open(encoding="utf-8-sig") as file:
        for index, row in enumerate(rows(file, path.suffix.lower(), build, context), 1):
            if not isinstance(row, dict):
                yield {"row": index, "error": "expected mutation object"}
                continue
            check_context(row.get("sequencingType"), context)
            if context.get("sampleId"):
                samples.add(str(context["sampleId"]))
            if row.get("sampleId"):
                context["sampleId"] = row["sampleId"]
                samples.add(str(row["sampleId"]))
                if len(samples) > 1:
                    raise ValueError("multiple samples: split the input first")
            yield from allele_records(row, index, build, path.suffix.lower())


def allele_records(row, index, build, fmt):
    """Normalize and validate a parsed variant row without assay assumptions."""
    raw = row.get("alternateAllele")
    alts = (
        raw if isinstance(raw, list) else raw.split(",") if isinstance(raw, str) else []
    )
    for alt in alts or [None]:
        record = {
            "row": index,
            "mutationId": row.get("mutationId"),
            "original": row,
            "alternate": alt,
        }
        missing = [
            k
            for k in (
                "chromosome",
                "position",
                "referenceAllele",
                "alternateAllele",
            )
            if not row.get(k) or row[k] == "."
        ]
        name = str(row.get("genomeBuild", build))
        chrom = str(row.get("chromosome")).strip()
        pos = str(row.get("position"))
        ref = str(row.get("referenceAllele")).upper()
        alt = str(alt).upper()
        if fmt == ".vcf" and "error" in row:
            record["error"] = row["error"]
        elif missing:
            record["error"] = "missing " + ", ".join(missing)
        elif (
            normalize_build(name)
            if fmt != ".json"
            else {
                "37": "GRCh37",
                "38": "GRCh38",
                "hg19": "GRCh37",
                "hg38": "GRCh38",
            }.get(name, name)
        ) != build:
            record["error"] = "unsupported or conflicting genomeBuild"
        elif not chrom or not re.fullmatch(r"[0-9]{1,10}", pos) or int(pos) < 1:
            record["error"] = "invalid chromosome or position"
        elif "endPosition" in row and row["endPosition"] != int(pos) + len(ref) - 1:
            record["error"] = "inconsistent inclusive endPosition"
        elif fmt == ".vcf" and "-" in (ref, alt):
            record["error"] = "VCF requires anchored alleles"
        elif not valid_alleles(ref, alt):
            record["error"] = "invalid referenceAllele or alternateAllele"
        else:
            record.update(
                chrom=chrom.removeprefix("chr"), pos=int(pos), ref=ref, alt=alt
            )
        yield record
