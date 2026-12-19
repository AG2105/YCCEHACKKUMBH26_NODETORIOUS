"""Fetch deployment reference assets at build time, never during a request.

ML_RESOURCE_MANIFEST_URL points to a JSON array of {path, url, sha256, bytes}.
Only data directories are writable; downloads are bounded and hash verified.
"""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA_ROOTS = ("ml/data/reference/", "ml/models/", "ml/pathways/data/",
              "reference/signatures/", "reference/drugs/generated/", "reference/cohorts/generated/")
MAX_TOTAL = 4_000_000_000  # Leave space for the Python inference dependencies.


def https(url):
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Resource URLs must use HTTPS without embedded credentials")
    return url


def target_path(name):
    if not isinstance(name, str) or not name.startswith(DATA_ROOTS):
        raise ValueError("Resource path must be inside an approved data directory")
    path = (ROOT / name).resolve()
    if not any(path.is_relative_to((ROOT / directory).resolve()) for directory in DATA_ROOTS):
        raise ValueError("Resource path escapes its data directory")
    return path


def download(spec):
    path = target_path(spec["path"])
    url = https(spec["url"])
    digest = spec["sha256"]
    if not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("Each resource needs a SHA256 checksum")
    size = spec["bytes"]
    if type(size) is not int or not 0 < size <= MAX_TOTAL:
        raise ValueError("Each resource needs its exact positive byte size")
    if path.is_file() and path.stat().st_size == size:
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() == digest:
                return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            checksum, received = hashlib.sha256(), 0
            with urlopen(url, timeout=120) as response:
                https(response.url)
                while chunk := response.read(1024 * 1024):
                    received += len(chunk)
                    if received > size:
                        raise ValueError("Resource exceeds declared size")
                    checksum.update(chunk)
                    output.write(chunk)
            if received != size or checksum.hexdigest() != digest:
                raise ValueError("Resource size or checksum mismatch")
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    url = os.environ.get("ML_RESOURCE_MANIFEST_URL")
    if not url:
        print("No ML resource manifest configured; reference-dependent modules retain unavailable status.")
        return
    with urlopen(https(url), timeout=60) as response:
        https(response.url)
        raw = response.read(1_048_577)
    if len(raw) > 1_048_576:
        raise ValueError("Resource manifest exceeds 1 MiB")
    specs = json.loads(raw)
    if not isinstance(specs, list) or len(specs) > 200:
        raise ValueError("Resource manifest must contain at most 200 resources")
    if sum(spec["bytes"] for spec in specs) > MAX_TOTAL:
        raise ValueError("Resources exceed the 4 GB deployment budget")
    paths = [target_path(spec["path"]) for spec in specs]
    if len(set(paths)) != len(paths):
        raise ValueError("Resource manifest repeats a path")
    for spec in specs:
        download(spec)
    # pyfaidx must not attempt an index rebuild on the read-only runtime filesystem.
    for path in paths:
        if str(path).endswith(".fai"):
            os.utime(path, None)
    print(f"Verified {len(specs)} deployment reference resources.")


if __name__ == "__main__":
    main()
