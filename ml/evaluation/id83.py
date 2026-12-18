"""Audit the pinned second catalogue inside the PCAWG WGS ZIP."""
import csv
import hashlib
import json
import struct
import zlib
from urllib.request import Request, urlopen

import numpy as np
from app.engines.signatures.indel import CHANNELS, decompose

from evaluation.outcomes import verified
from ml.signatures.pcawg_download import CACHE, SOURCES


def audit():
    path = CACHE / "indel.prefix"
    size = 456236
    if path.exists():
        data = path.read_bytes()
    else:
        url = SOURCES["base"] + SOURCES["files"]["wgs96.prefix"]["key"]
        with urlopen(Request(url, headers={"Range": f"bytes=0-{size-1}"}), timeout=90) as response:
            data = response.read(size)
    if hashlib.sha256(data).hexdigest() != "afea52b14f8b4d44915fe00b5fdc12d8a37e62adc58dabf208d724d678eb4a1a":
        raise ValueError("Unverified PCAWG archive prefix")
    if not path.exists():
        path.write_bytes(data)
    raw = zlib.decompress(data[324794:-16], -15)
    marker, crc, packed, length = struct.unpack("<4sIII", data[-16:])
    if (marker, crc, packed, length) != (b"PK\x07\x08", zlib.crc32(raw), size-324794-16, len(raw)):
        raise ValueError("Indel CRC or length mismatch")
    header, *rows = csv.reader(raw.decode().splitlines())
    channels = {}
    for op, kind, n, repeat, *counts in rows:
        label = {"MH": "M", "repeats": "R"}.get(kind, kind)
        key = f"{n.rstrip('+')}:{op.title()}:{label}:{repeat.rstrip('+')}"
        channels[key] = list(map(int, counts))
    if len(rows) != 83 or set(channels) != set(CHANNELS) or len(set(header[4:])) != len(header)-4:
        raise ValueError("Invalid ID83 table")
    matrix = verified("id.txt")
    scores = []
    empty = 0
    for i in range(len(header)-4):
        counts = {key: values[i] for key, values in channels.items()}
        if not sum(counts.values()):
            empty += 1
            continue
        scores.append(decompose(counts, matrix)["reconstructionCosine"])
    return {"samples": len(scores), "empty": empty, "meanReconstruction": float(np.mean(scores)),
            "medianReconstruction": float(np.median(scores))}


if __name__ == "__main__":
    print(json.dumps(audit(), allow_nan=False))
