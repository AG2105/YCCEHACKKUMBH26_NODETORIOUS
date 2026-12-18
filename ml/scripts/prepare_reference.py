"""Install the pinned UCSC GRCh38 FASTA, verifying bytes before indexing."""
import argparse
import gzip
import hashlib
import json
import shutil
from pathlib import Path
from urllib.request import urlopen

from pyfaidx import Fasta

ROOT = Path(__file__).resolve().parents[2]
URL = "https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/hg38.fa.gz"
MD5 = "1c9dcaddfa41027f17cd8f7a82c7293b"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="explicitly fetch the ~938 MiB public archive")
    args = parser.parse_args()
    directory = ROOT / "ml/data/reference/genome"
    directory.mkdir(parents=True, exist_ok=True)
    archive, fasta = directory / "hg38.fa.gz.part", directory / "hg38.fa"
    if fasta.exists():
        provenance = directory / "hg38.provenance.json"
        if not Path(str(fasta) + ".fai").is_file() or not provenance.is_file() or json.loads(provenance.read_text()).get("archiveMd5") != MD5:
            raise FileExistsError("Existing reference lacks the verified installer index/provenance; preserving it")
        with Fasta(str(fasta), as_raw=True, rebuild=False) as genome:
            if len(genome["chr1"]) != 248956422:
                raise ValueError("Installed GRCh38 chromosome 1 mismatch")
        print(f"Verified reference already installed: {fasta}")
        return
    if not archive.exists() and (directory / "hg38.fa.gz").exists():
        archive = directory / "hg38.fa.gz"
    if not archive.exists():
        if not args.download:
            parser.error("Archive missing; rerun with --download to retrieve the reference")
        with urlopen(URL, timeout=60) as source, archive.open("wb") as target:
            shutil.copyfileobj(source, target, 1024 * 1024)
    checksum, sha = hashlib.md5(), hashlib.sha256()
    with archive.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            checksum.update(block)
            sha.update(block)
    if checksum.hexdigest() != MD5:
        raise ValueError("GRCh38 archive checksum mismatch; no reference installed")
    temporary = directory / "hg38.fa.part"
    with gzip.open(archive, "rb") as source, temporary.open("wb") as target:
        shutil.copyfileobj(source, target, 1024 * 1024)
    with Fasta(str(temporary), as_raw=True, sequence_always_upper=True) as genome:
        if len(genome["chr1"]) != 248956422:
            raise ValueError("GRCh38 chromosome 1 mismatch")
    temporary.rename(fasta)
    Path(str(temporary) + ".fai").rename(Path(str(fasta) + ".fai"))
    (directory / "hg38.provenance.json").write_text(json.dumps({
        "assembly": "GRCh38", "source": URL, "archiveMd5": MD5,
        "archiveSha256": sha.hexdigest(), "index": str(fasta) + ".fai",
    }, indent=2) + "\n")
    if archive.name.endswith(".part"):
        archive.rename(directory / "hg38.fa.gz")
    print(f"Verified and indexed {fasta}")


if __name__ == "__main__":
    main()
