import csv
import json
import re

from .sbs96 import DNA


def check_context(value, context):
    if value is not None:
        if str(value).upper() != "WGS":
            raise ValueError("Only WGS is supported by the genome opportunity matrix")
        context["sequencingType"] = "WGS"


def rows(file, fmt, build, context):
    if fmt == ".json":
        data = json.load(file)
        if isinstance(data, dict) and "mutations" in data:
            check_context(data.get("sequencingType"), context)
            metadata = data.get("sampleMetadata", [])
            if not isinstance(metadata, list) or len(metadata) > 1:
                raise ValueError("expected single-sample metadata")
            for sample in metadata:
                if not isinstance(sample, dict) or sample.get("genomeBuild", build) != build:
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
                for name in re.findall(r"GRCh\d+|hg\d+", line):
                    if {"hg19": "GRCh37", "hg38": "GRCh38"}.get(name, name) != build:
                        raise ValueError("VCF reference conflict")
            if line.startswith("#") or not line.strip():
                continue
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) < 8:
                yield {"error": "truncated VCF row", "mutationId": fields[2] if len(fields)>2 else None}
                continue
            yield dict(zip(("chromosome", "position", "mutationId",
                            "referenceAllele", "alternateAllele"), fields))
    elif fmt == ".maf":
        reader = csv.DictReader((line for line in file if not line.startswith("#")), delimiter="\t")
        for row in reader:
            check_context(row.get("sequencingType") or row.get("Sequencing_Type"), context)
            ref = row.get("Reference_Allele")
            alt = row.get("Tumor_Seq_Allele2")
            first = row.get("Tumor_Seq_Allele1")
            if first and first not in (ref, alt, "."):
                alt = [first, alt] if alt and alt != ref else first
            yield {"chromosome": row.get("Chromosome"), "position": row.get("Start_Position"),
                       "referenceAllele": ref, "alternateAllele": alt, "gene": row.get("Hugo_Symbol"),
                       "mutationId": row.get("mutationId") or row.get("Mutation_ID") or row.get("dbSNP_RS"),
                       "genomeBuild": row.get("NCBI_Build", build), "sampleId": row.get("Tumor_Sample_Barcode")}
    else:
        raise ValueError("expected .json, .vcf or .maf")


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
            raw = row.get("alternateAllele")
            alts = raw if isinstance(raw, list) else raw.split(",") if isinstance(raw, str) else []
            for alt in alts or [None]:
                record = {"row": index, "mutationId": row.get("mutationId"), "original": row, "alternate": alt}
                missing = [k for k in ("chromosome", "position", "referenceAllele", "alternateAllele")
                           if not row.get(k) or row[k] == "."]
                name = str(row.get("genomeBuild", build))
                chrom = str(row.get("chromosome")).strip()
                pos = str(row.get("position"))
                ref = str(row.get("referenceAllele")).upper()
                alt = str(alt).upper()
                if path.suffix.lower() == ".vcf" and "error" in row:
                    record["error"] = row["error"]
                elif missing:
                    record["error"] = "missing " + ", ".join(missing)
                elif {"37": "GRCh37", "38": "GRCh38", "hg19": "GRCh37", "hg38": "GRCh38"}.get(name, name) != build:
                    record["error"] = "unsupported or conflicting genomeBuild"
                elif not chrom or not re.fullmatch(r"[0-9]{1,10}", pos) or int(pos) < 1:
                    record["error"] = "invalid chromosome or position"
                elif "endPosition" in row and row["endPosition"] != int(pos)+len(ref)-1:
                    record["error"] = "inconsistent inclusive endPosition"
                elif path.suffix.lower() == ".vcf" and "-" in (ref, alt):
                    record["error"] = "VCF requires anchored alleles"
                elif ref == alt or any(a != "-" and (not a or set(a)-set(DNA)) for a in (ref, alt)):
                    record["error"] = "invalid referenceAllele or alternateAllele"
                else:
                    record.update(chrom=chrom.removeprefix("chr"), pos=int(pos), ref=ref, alt=alt)
                yield record
