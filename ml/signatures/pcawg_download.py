"""Retrieve only the prefix needed for the pilot, and the shared hs37d5 reference."""
import argparse
import gzip
import hashlib
import json
import shutil
import time
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "pcawg_cache"
SOURCES = json.loads((ROOT / "pcawg_sources.json").read_text())


def digest(path, algorithm="sha256"):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def fetch(name):
    CACHE.mkdir(exist_ok=True)
    spec = SOURCES["files"][name]
    target = CACHE / name
    tmp = CACHE / (name + ".part")
    size = spec["bytes"]
    if not target.exists():
        start = tmp.stat().st_size if tmp.exists() else 0
        failures = 0
        while start < size:
            end = min(size, start + 1024**2) - 1
            request = Request(SOURCES["base"] + spec["key"], headers={"Range": f"bytes={start}-{end}"})
            try:
                with urlopen(request, timeout=60) as response:
                    expected = f"bytes {start}-{end}/{spec.get('objectBytes', size)}"
                    if response.headers.get("Content-Range") != expected:
                        raise ValueError(f"unexpected response for {name}, expected {expected}")
                    with tmp.open("ab") as out:
                        while block := response.read(65536):
                            out.write(block)
                if tmp.stat().st_size != end+1:
                    raise OSError("incomplete transfer")
                failures = 0
            except OSError:
                failures = 0 if tmp.exists() and tmp.stat().st_size > start else failures + 1
                if failures >= 4:
                    raise
                time.sleep(2**failures)
            start = tmp.stat().st_size if tmp.exists() else 0
    path = target if target.exists() else tmp
    algorithm = "md5" if "md5" in spec else "sha256"
    if path.stat().st_size != size or digest(path, algorithm) != spec[algorithm]:
        raise ValueError(f"size/checksum mismatch: {path}")
    if path == tmp:
        tmp.replace(target)
    return target


def prepare_reference():
    archive = fetch("genome.fa.gz")
    index = fetch("genome.fa.gz.fai")
    fasta = CACHE / "genome.fa"
    # Regenerate from the verified archive so a stale FASTA cannot pass by name.
    if not fasta.exists() or not (CACHE / "genome.sha256").exists() or (
            digest(fasta) != (CACHE / "genome.sha256").read_text()):
        tmp = CACHE / "genome.fa.part"
        with gzip.open(archive) as src, tmp.open("wb") as out:
            shutil.copyfileobj(src, out, 1024**2)
        tmp.replace(fasta)
        (CACHE / "genome.sha256").write_text(digest(fasta))
    shutil.copyfile(index, CACHE / "genome.fa.fai")
    return fasta


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference", action="store_true")
    if parser.parse_args().reference:
        print(prepare_reference())
    else:
        for key in SOURCES["files"]:
            if key != "genome.fa.gz":
                print(fetch(key))
