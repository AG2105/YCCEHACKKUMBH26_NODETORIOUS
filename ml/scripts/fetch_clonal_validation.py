"""Fetch only the small, explicitly pinned public validation tables."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def fetch(destination: Path) -> None:
    specification = json.loads((ROOT / "evaluation/public_data_sources.json").read_text())
    destination.mkdir(parents=True, exist_ok=True)
    for filename, record in specification.items():
        path = destination / filename
        data = path.read_bytes() if path.exists() else None
        if data is None:
            with urlopen(record["url"], timeout=60) as response:
                data = response.read(record["bytes"] + 1)
        if len(data) != record["bytes"] or hashlib.sha256(data).hexdigest() != record["sha256"]:
            raise ValueError("Public source size or SHA-256 mismatch: " + filename)
        if not path.exists():
            path.write_bytes(data)
        print(filename, len(data), record["sha256"])
    (destination / "manifest.json").write_text(json.dumps(specification, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--destination", type=Path, default=ROOT / "data/validation/clonal")
    fetch(parser.parse_args().destination)
