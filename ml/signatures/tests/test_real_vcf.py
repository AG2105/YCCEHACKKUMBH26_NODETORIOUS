import os

import pytest

from ml.signatures import hs37d5
from ml.signatures import real_vcf as audit
from ml.signatures.input_parser import records
from ml.signatures.sbs96 import BUILDS, profile


def test_signed_channels():
    a = dict.fromkeys(audit.LABELS, 1)
    b = dict(reversed(list(a.items())))
    assert audit.differences(a, b)["exact"]
    b["A[C>A]A"] = 0
    b["T[T>G]T"] = 2
    result = audit.differences(a, b)
    assert result["delta"] == {"A[C>A]A": 1, "T[T>G]T": -1}
    assert result["l1"] == 2 and result["cosine"] < 1


def test_adjacency_respects_chromosome():
    calls = [
        {"chrom": c, "pos": p}
        for c, p in [("1", 1), ("2", 2), ("1", 4), ("1", 6), ("1", 5)]
    ]
    assert audit.adjacent(calls) == calls[2:]


def test_build_and_alias(tmp_path):
    path = tmp_path / "record.vcf"
    line = "chr1\t1230448\t.\tG\tA,C\t.\tPASS\t.\n"
    for bad in (
        "##reference=GRCh38",
        "##reference=hs38DH.fa",
        "##reference=ftp://ftp.sanger.ac.uk/pub/project/PanCancer/genome.fa.gz",
        "##reference=file:///refs/hs37d5.fa",
        "##assembly=b37",
        "##contig=<ID=1,length=249250621>",
    ):
        target = (
            "GRCh37"
            if bad in ("##reference=GRCh38", "##reference=hs38DH.fa")
            else "GRCh38"
        )
        path.write_text(bad + "\n" + line)
        with pytest.raises(ValueError, match="reference conflict"):
            list(records(path, target))
    for good in (
        "##reference=GRCh37",
        "##reference=grch37.p13",
        "##reference=ftp://ftp.sanger.ac.uk/pub/project/PanCancer/genome.fa.gz",
        "##reference=file:///refs/hs37d5.fa",
        "##contig=<ID=1,length=249250621>",
    ):
        path.write_text(good + "\n" + line)
        assert [
            (r["chrom"], r["pos"], r["alt"]) for r in records(path, audit.BUILD)
        ] == [
            ("1", 1230448, "A"),
            ("1", 1230448, "C"),
        ]


def test_maf_assembly_and_column_edges(tmp_path, monkeypatch):
    maf = tmp_path / "edges.maf"
    maf.write_text(
        "Chromosome\tStart_position\tReference_Allele\tTumor_Seq_Allele1\tTumor_Seq_Allele2\tNCBI_Build\n"
        "chr1\t2\tC\tT\t.\ths37d5\n"
        "1\t3\tG\tG\tA\tGRCh37-lite\n"
        "1\t4\tA\tA\tC\thg18\n"
        "1\t5\tT\tT\tG\t38\n"
        "1\t6\tC\tC\tT\tb38\n"
    )
    parsed = list(records(maf, audit.BUILD))
    assert [(r["chrom"], r["pos"], r["alt"]) for r in parsed[:2]] == [
        ("1", 2, "T"),
        ("1", 3, "A"),
    ]
    assert [r["error"] for r in parsed[2:]] == [
        "unsupported or conflicting genomeBuild",
        "unsupported or conflicting genomeBuild",
        "unsupported or conflicting genomeBuild",
    ]
    monkeypatch.setitem(BUILDS, audit.BUILD, 6)
    fasta = tmp_path / "dual.fa"
    fasta.write_text(">1\nACGATC\n>chr1\nACGATC\n")
    with pytest.raises(ValueError, match="conflicting chromosome 1 aliases"):
        profile([], fasta, audit.BUILD)
    index = fasta.with_suffix(".fa.fai")
    timestamp = index.stat().st_mtime_ns
    fasta.write_text(">1\nACGATC\n>MT\nACGATC\n")
    os.utime(fasta, ns=(timestamp, timestamp))
    _, res = profile(
        [
            {"chrom": "chr1", "pos": 2, "ref": "C", "alt": "T"},
            {"chrom": "M", "pos": 2, "ref": "C", "alt": "T"},
        ],
        fasta,
        audit.BUILD,
    )
    assert "MT\t" in index.read_text()
    assert res["acceptedCount"] == 1
    assert [r["error"] for r in res["rejected"]] == ["unknown chromosome"]


def test_range_rejects_ignored_resume(tmp_path, monkeypatch):
    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    path = tmp_path / "part"
    path.write_bytes(b"x")
    monkeypatch.setattr(hs37d5, "urlopen", lambda *a, **kw: Response())
    with pytest.raises(ValueError, match="range"):
        hs37d5.transfer(path, 10, 15)
    assert path.read_bytes() == b"x"


@pytest.mark.skipif(
    not (audit.CACHE / "maf.prefix").exists(), reason="public MAF prefix absent"
)
def test_native_maf(tmp_path):
    probe = audit.maf_probe(tmp_path, None)
    assert probe["snps"] == 6341 and probe["contextCenterMismatches"] == 0
    assert not probe["parserErrors"]


@pytest.mark.skipif(
    not (audit.CACHE / "pilot.tgz").exists(), reason="public pilot absent"
)
def test_real_alleles(tmp_path):
    lengths = audit.check_index()
    assert lengths["1"] == 249250621 and "MT" in lengths and "chr1" not in lengths
    info, path = next(audit.cohort())
    assert info["parsedAlleles"] == 10548
    assert audit.replay(path, tmp_path, info, None)["sameParsedAlleles"]
    if (audit.CACHE / "genome.fa.gz.part").exists() and (
        audit.CACHE / "genome.fa.gz.part"
    ).stat().st_size >= 5559880:
        seq = audit.prefix_sequence()
        calls = list(records(path, audit.BUILD))
        assert audit.partial_check(seq, calls) == {"checked": 49, "mismatches": 0}
        r = next(x for x in calls if x["chrom"] == "1" and x["pos"] <= len(seq))
        assert audit.partial_check(seq, [dict(r, ref="N")])["mismatches"] == 1


@pytest.mark.skipif(
    not (audit.CACHE / "genome.fa.gz").exists(), reason="full hs37d5 absent"
)
def test_indexed_real_genome():
    output = audit.run()
    assert output["status"] == "processed"
    assert output["indexedContigs"] == 86
    assert output["indexVerification"]["chr1Length"] == 249250621
    assert output["indexVerification"]["hasHs37d5"]
    assert not output["indexVerification"]["hasChr1"]
    assert output["independentMafPrefix"]["accepted"] == 6341
    assert output["independentMafPrefix"]["refMismatches"] == 0
    assert output["independentMafPrefix"]["contextChannelMismatches"] == 0
    assert len(output["samples"]) == 10
    for sample in output["samples"]:
        summary = sample["audit"]
        assert (
            summary["accepted"] + summary["nonSBS"] + summary["rejected"]
            == sample["parsedAlleles"]
        )
        assert sample["vcfDerivedMaf"]["sameChannels"]
        assert summary["refMismatches"] == 0
        assert sample["outsideIndex"] == 0
        assert sum(sample["observed"].values()) == summary["accepted"]
        assert sample["excludingAdjacentDiagnostic"]["exact"]
        assert sample["excludingAdjacentDiagnostic"]["l1"] == 0
        assert sample["channels"]["l1"] == sample["adjacentCalls"]
        assert 0 <= sample["refitExposureCosine"] <= 1
        assert 0 <= sample["crossCatalogueSpectrumCosine"] <= 1
    fasta = audit.CACHE / "genome.fa"
    first = next(
        r
        for r in records(audit.CACHE / "sample1.vcf", audit.BUILD)
        if r.get("chrom") == "1"
    )
    aliased, aliased_audit = profile(
        [
            dict(first, chrom="chr1"),
            dict(first, chrom="chrM"),
            dict(first, ref="N"),
        ],
        fasta,
        audit.BUILD,
    )
    assert aliased_audit["acceptedCount"] == 1
    assert sum(aliased.values()) == 1
    assert [r["error"] for r in aliased_audit["rejected"]] == [
        "unknown chromosome",
        "reference allele mismatch",
    ]
