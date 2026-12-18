"""Pinned official archives. Verify the bytes again before every analysis."""

import csv
import hashlib
import io
import json
import re
import zipfile
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from urllib.request import urlopen

DATA = Path(__file__).parent / "data"
PINS = {
    "reactome.zip": {
        "database": "Reactome",
        "datasetVersion": "92",
        "url": "https://download.reactome.org/92/ReactomePathways.gmt.zip",
        "sha256": "023760f44afd73f5f99030c55c2c10690aee979284af36b34ba43286e1b8d0fc",
    },
    "hgnc.tsv": {
        "database": "HGNC",
        "datasetVersion": "2026-12-01",
        "url": "https://storage.googleapis.com/public-download-files/hgnc/archive/archive/monthly/tsv/hgnc_complete_set_2026-12-01.tsv",
        "sha256": "93072525b78fe9af096a1ce20faf94aaa2f82344ee45bf690bd7111cf8937d6f",
    },
}


@dataclass(frozen=True)
class Reference:
    approved: set[str]
    pathways: dict[str, tuple[str, set[str]]]
    sources: list[dict]
    excluded: list[str]


def verify(path, spec):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != spec["sha256"]:
            raise ValueError(f"Checksum mismatch for {path.name}")


def download(directory=DATA):
    directory.mkdir(exist_ok=True, parents=True)
    manifest = directory / "manifest.json"
    if manifest.exists() and all((directory / name).exists() for name in PINS):
        return load(directory)
    sources = []
    for name, spec in PINS.items():
        target = directory / name
        with TemporaryDirectory(dir=directory) as staging:
            temp = Path(staging) / name
            with temp.open("wb") as tmp, urlopen(spec["url"], timeout=120) as response:
                copyfileobj(response, tmp)
            verify(temp, spec)
            temp.replace(target)
            retrieved = datetime.now(UTC)
        sources.append(dict(**spec, retrievedAt=retrieved.isoformat()))
    manifest.write_text(json.dumps(sources, indent=2) + "\n", encoding="utf8")
    return load(directory)


def load(directory=DATA):
    manifest = directory / "manifest.json"
    if not manifest.exists():
        raise ValueError("Missing references. Run python -m ml.pathways.cli download")
    sources = json.loads(manifest.read_text(encoding="utf8"))
    for (name, spec), source in zip(PINS.items(), sources, strict=True):
        if not isinstance(source, dict) or any(
            source.get(k) != v for k, v in spec.items()
        ):
            raise ValueError("Manifest does not match pinned releases")
        if not datetime.fromisoformat(source.get("retrievedAt", "")).tzinfo:
            raise ValueError("Missing retrieval timezone")
        verify(directory / name, spec)
    pins = tuple(
        (name, spec["datasetVersion"], spec["sha256"]) for name, spec in PINS.items()
    )
    approved, pathways, excluded = _cached(directory, pins)
    # Preserve mutable return types without sharing callers' state.
    return Reference(
        set(approved),
        {key: (name, set(genes)) for key, name, genes in pathways},
        sources,
        list(excluded),
    )


@lru_cache(maxsize=1)
def _cached(directory, pins):
    """Retain only parsed annotations. Recheck the actual parse buffer on a miss."""
    contents = {}
    for name, _, digest in pins:
        raw = (directory / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError(f"Checksum mismatch for {name}")
        contents[name] = raw
    hgnc, reactome = contents["hgnc.tsv"], contents["reactome.zip"]
    with io.TextIOWrapper(io.BytesIO(hgnc), encoding="utf-8-sig", newline="") as stream:
        approved = {
            r["symbol"]
            for r in csv.DictReader(stream, delimiter="\t")
            if r["status"] == "Approved"
        }
    with zipfile.ZipFile(io.BytesIO(reactome)) as archive:
        rows = archive.read("ReactomePathways.gmt").decode("utf8").splitlines()
    pathways = {}
    excluded = set()
    for row in rows:
        name, identifier, *genes = row.split("\t")
        if (
            not re.fullmatch("R-HSA-[0-9]+", identifier)
            or identifier in pathways
            or not name
        ):
            raise ValueError("Invalid human pathway record")
        excluded.update(set(genes) - approved)
        pathways[identifier] = name, set(genes) & approved
    if not approved or not any(members for _, members in pathways.values()):
        raise ValueError("Empty approved human annotation set")
    return (
        frozenset(approved),
        tuple((key, name, frozenset(genes)) for key, (name, genes) in pathways.items()),
        tuple(sorted(excluded)),
    )
