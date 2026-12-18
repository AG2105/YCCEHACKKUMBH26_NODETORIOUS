import csv
import hashlib
import io
import json
import re
from functools import lru_cache
from pathlib import Path

import numpy as np

from .sbs96 import LABELS

ROOT = Path(__file__).resolve().parents[2] / "reference/signatures"
MANIFEST = json.loads((ROOT / "manifest.json").read_text())
VERSION = MANIFEST["version"]


def parse_matrix(data):
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text), delimiter="\t" if "\t" in text else ",")
    ids = next(reader, [])[1:]
    if not ids or len(set(ids)) != len(ids) or not all(re.fullmatch(r"SBS\d+[a-z]*", s) for s in ids):
        raise ValueError("invalid signature IDs")
    rows = {}
    for row in reader:
        if len(row) != len(ids)+1 or row[0] in rows:
            raise ValueError("duplicate or malformed matrix row")
        rows[row[0]] = row[1:]
    if set(rows) != set(LABELS):
        raise ValueError("expected 96 distinct SBS labels")
    matrix = np.array([rows[label] for label in LABELS], dtype=float)
    sums = matrix.sum(axis=0)
    if not np.isfinite(matrix).all() or (matrix < 0).any() or not np.allclose(sums, 1):
        raise ValueError("invalid signature probabilities")
    return ids, matrix / sums


def location(build):
    if build not in MANIFEST["sha256"]:
        raise ValueError("unsupported genome build")
    return ROOT / f"{VERSION}_SBS_{build}.txt"


@lru_cache(maxsize=2)
def _cached(data, version, build, digest):
    """Private parsed snapshots, one slot per supported assembly."""
    ids, matrix = parse_matrix(data)
    matrix.flags.writeable = False
    return tuple(ids), matrix


def load(build, data=None):
    path = location(build)
    if data is None:
        if not path.exists():
            raise FileNotFoundError(f"Missing {path}. Run python -m reference.signatures.download_references --genome-build {build}")
        data = path.read_bytes()
    data = bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    if digest != MANIFEST["sha256"][build]:
        raise ValueError(f"{path.name} failed SHA256 verification")
    ids, matrix = _cached(data, VERSION, build, digest)
    return list(ids), matrix.copy(), {"genomeBuild": build, "referenceVersion": VERSION, "sha256": digest}
