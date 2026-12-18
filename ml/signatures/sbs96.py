from .fasta_index import indexed_fasta

DNA = "ACGT"
LABELS = [f"{l}[{change}]{r}" for change in ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]
          for l in DNA for r in DNA]
COMP = str.maketrans(DNA, "TGCA")
BUILDS = {"GRCh37": 249250621, "GRCh38": 248956422}


def category(tri, alt):
    if tri[1] in "AG":
        tri = tri.translate(COMP)[::-1]
        alt = alt.translate(COMP)
    return f"{tri[0]}[{tri[1]}>{alt}]{tri[2]}"


def profile(records, fasta, build):
    counts = dict.fromkeys(LABELS, 0)
    seen, accepted, rejected, excluded = set(), [], [], []
    with indexed_fasta(fasta) as genome:
        if "1" not in genome and "chr1" not in genome:
            raise ValueError("Cannot check build: FASTA must contain chromosome 1")
        if "1" in genome and "chr1" in genome:
            raise ValueError("FASTA contains conflicting chromosome 1 aliases")
        for key in ("1", "chr1"):
            if key in genome and len(genome[key]) != BUILDS[build]:
                raise ValueError("FASTA chromosome 1 length conflicts with build")
        for record in records:
            try:
                if "error" in record:
                    raise ValueError(record["error"])
                chrom, pos, ref, alt = (record[k] for k in ("chrom", "pos", "ref", "alt"))
                bare = chrom.removeprefix("chr")
                key = next((k for k in (bare, "chr" + bare) if k in genome), None)
                if not key:
                    raise ValueError("unknown chromosome")
                seq = genome[key]
                i = pos - 1
                if i + len(ref) > len(seq):
                    raise ValueError("coordinate out of range")
                if ref != "-" and seq[i:i+len(ref)] != ref:
                    raise ValueError("reference allele mismatch")
                identity = key, pos, ref, alt
                if identity in seen:
                    raise ValueError("duplicate")
                seen.add(identity)
                if "-" in (ref, alt) or len(ref) != 1 or len(alt) != 1:
                    excluded.append(record)
                    continue
                if not i or pos == len(seq):
                    raise ValueError("missing flank")
                tri = seq[i-1:i+2]
                if set(tri) - set(DNA):
                    raise ValueError("ambiguous context")
                label = category(tri, alt)
                counts[label] += 1
                accepted.append(dict(record, category=label))
            except ValueError as exc:
                rejected.append(dict(record, error=str(exc)))
    return counts, {"accepted": accepted, "rejected": rejected, "nonSBS": excluded,
                        "acceptedCount": len(accepted), "rejectedCount": len(rejected),
                        "nonSBSCount": len(excluded)}
