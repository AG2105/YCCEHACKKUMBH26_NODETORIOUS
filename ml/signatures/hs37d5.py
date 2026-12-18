"""Resume the exact PCAWG hs37d5 compressed FASTA from 1000 Genomes."""

import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from http.client import IncompleteRead
from urllib.request import Request, urlopen

from .pcawg_download import CACHE, SOURCES, digest, prepare_reference

URL = "https://1000genomes.s3.amazonaws.com/technical/reference/phase2_reference_assembly_sequence/hs37d5.fa.gz"
SPEC = SOURCES["files"]["genome.fa.gz"]
SIZE = SPEC["bytes"]
ETAG = '"' + SPEC["md5"] + '"'
BLOCK = 8 * 1024**2


def transfer(path, start, end):
    for attempt in range(8):
        pos = start + (path.stat().st_size if path.exists() else 0)
        if pos == end:
            return path
        if pos > end:
            raise ValueError(f"Oversized range {path}")
        request = Request(
            URL,
            headers={
                "Range": f"bytes={pos}-{end - 1}",
                "If-Match": ETAG,
                "Accept-Encoding": "identity",
            },
        )
        try:
            with urlopen(request, timeout=60) as response:
                if (
                    response.status != 206
                    or response.headers.get("ETag") != ETAG
                    or response.headers.get("Content-Range")
                    != f"bytes {pos}-{end - 1}/{SIZE}"
                    or int(response.headers.get("Content-Length", -1)) != end - pos
                ):
                    raise ValueError("Unexpected hs37d5 range, size or ETag")
                with path.open("ab") as out:
                    while block := response.read(65536):
                        out.write(block)
            if path.stat().st_size == end - start:
                return path
        except (OSError, IncompleteRead):
            if attempt == 7:
                raise
        time.sleep(min(2**attempt, 15))
    raise OSError(f"Incomplete range {path}")


def acquire():
    target = CACHE / "genome.fa.gz"
    if target.exists():
        return prepare_reference()
    prefix = CACHE / "genome.fa.gz.part"
    n = prefix.stat().st_size if prefix.exists() else 0
    if n > SIZE:
        raise ValueError("Invalid partial FASTA length")
    chunks = CACHE / "hs37d5-ranges"
    chunks.mkdir(exist_ok=True)
    if n:
        start = max(n - 65536, 0)
        overlap = transfer(chunks / f"check-{start}-{n}", start, n)
        with prefix.open("rb") as old:
            old.seek(start)
            if old.read() != overlap.read_bytes():
                raise ValueError("Partial reference does not match 1000 Genomes")

    def piece(start):
        end = min(SIZE, start + BLOCK)
        return transfer(chunks / f"{start}-{end}", start, end)

    with ThreadPoolExecutor(max_workers=4) as pool:
        parts = list(pool.map(piece, range(n, SIZE, BLOCK)))
    if n:
        parts.insert(0, prefix)
    tmp = chunks / "assembled.part"
    with tmp.open("wb") as out:
        for path in parts:
            with path.open("rb") as src:
                shutil.copyfileobj(src, out, 1024**2)
    if tmp.stat().st_size != SIZE or digest(tmp, "md5") != SPEC["md5"]:
        raise ValueError("Whole compressed reference failed official MD5")
    tmp.replace(target)
    for path in parts:
        if path.parent == chunks:
            path.unlink()
    return prepare_reference()


if __name__ == "__main__":
    print(acquire())
