"""Reference-aware allele utilities. Return mappings; never rewrite stored profiles.

Caller declares the assembly of its indexed FASTA. Unanchored insertion input
uses an explicit between-bases convention: position is the preceding base.
Unanchored deletion input position is the first deleted base. No liftover.
"""
from pyfaidx import Fasta

from app.core.exceptions import ResourceUnavailable
from ml.signatures.sbs96 import BUILDS


class ReferenceNormalizer:
    def __init__(self, path, build):
        from pathlib import Path
        if build not in ("GRCh37", "GRCh38") or not Path(str(path) + ".fai").is_file():
            raise ResourceUnavailable("Declared build and pre-existing index required")
        self.build = build
        self.genome = Fasta(str(path), as_raw=True, sequence_always_upper=True, rebuild=False)
        key=next((k for k in ("1","chr1") if k in self.genome),None)
        if key is None or len(self.genome[key])!=BUILDS[build]:
            self.genome.close()
            raise ResourceUnavailable("FASTA chromosome 1 length conflicts with declared assembly")

    def close(self):
        self.genome.close()

    def normalize(self, chromosome, position, ref, alt, *, build, unanchored=False):
        if build != self.build:
            raise ValueError("Assembly mismatch; liftover not supported")
        key = next((k for k in (chromosome, "chr" + chromosome) if k in self.genome), None)
        if key is None or not isinstance(position, int) or position < 1:
            raise ValueError("Invalid chromosome or position")
        ref, alt = ref.upper(), alt.upper()
        original = {"chromosome": chromosome, "position": position, "referenceAllele": ref, "alternateAllele": alt}
        seq = self.genome[key]
        if unanchored and ref == "-" and alt != "-":
            anchor = seq[position-1:position]
            ref, alt = anchor, anchor + alt
        elif unanchored and alt == "-" and ref != "-":
            if position == 1:
                raise ValueError("Left anchor unavailable")
            position -= 1
            anchor = seq[position-1:position]
            ref, alt = anchor + ref, anchor
        if not ref or not alt or set(ref + alt) - set("ACGT") or ref == alt:
            raise ValueError("Unresolved or unsupported allele")
        if seq[position-1:position-1+len(ref)] != ref:
            raise ValueError("Reference allele mismatch")
        # Trim shared suffixes, extending left when an indel would become empty.
        while ref[-1] == alt[-1]:
            if len(ref) == 1 or len(alt) == 1:
                if len(ref) == len(alt) or position == 1:
                    break
                base = seq[position-2:position-1]
                if base not in "ACGT" or not base:
                    raise ValueError("Ambiguous left context")
                ref, alt = base + ref, base + alt
                position -= 1
            ref, alt = ref[:-1], alt[:-1]
        while len(ref) > 1 and len(alt) > 1 and ref[0] == alt[0]:
            ref, alt, position = ref[1:], alt[1:], position + 1
        return {"schemaVersion": "reference-normalization-1", "genomeBuild": build,
                "original": original,
                "normalized": {"chromosome": chromosome, "position": position,
                               "referenceAllele": ref, "alternateAllele": alt},
                "identityPolicy": "Explicit mapping only; create a versioned derived profile before persistence"}
