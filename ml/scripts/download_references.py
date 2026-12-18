"""Print a dataset guide or explicitly fetch a checksum-pinned public artifact."""
import argparse
import hashlib
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url: str, expected: str, destination: Path) -> None:
    """Publish complete, verified files only, preserving any existing release."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    with TemporaryDirectory(dir=destination.parent) as tmp:
        partial = Path(tmp) / "artifact.part"
        with build_opener(NoRedirect).open(url, timeout=60) as response:
            with partial.open("xb") as stream:
                while block := response.read(1024 * 1024):
                    digest.update(block)
                    stream.write(block)
        if not partial.stat().st_size or digest.hexdigest() != expected.lower():
            raise ValueError("Empty response or SHA-256 mismatch")
        destination.hardlink_to(partial)


def main() -> None:
    guide = ROOT / "docs" / "DATASETS.md"
    rows = {line.split("|")[1].strip().lower(): line
            for line in guide.read_text(encoding="utf-8").splitlines()
            if line.startswith("| ") and "[" in line}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", choices=sorted(rows))
    parser.add_argument("--url", help="Authorized direct public HTTPS file")
    parser.add_argument("--sha256", help="Expected digest from a trusted source")
    args = parser.parse_args()
    row = rows[args.dataset]
    print(row)
    if not args.url or not args.sha256:
        parser.error("Manual acquisition required or supply --url and --sha256")
    url = urlsplit(args.url)
    provider = urlsplit(row.split("](")[1].split(")")[0]).hostname
    name = url.path.rsplit("/", 1)[-1]
    if (url.scheme != "https" or url.netloc != provider or url.query or url.fragment
            or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", name)
            or not re.fullmatch(r"[a-fA-F0-9]{64}", args.sha256)):
        parser.error("Expected provider-hosted file and 64 hex SHA-256 characters")
    sys.path.insert(0, str(ROOT))
    from app.core.config import settings

    target = settings.data_dir / row.split("|")[3].strip() / name
    try:
        fetch(args.url, args.sha256, target)
    except (OSError, ValueError) as exc:
        parser.error(f"Download failed ({type(exc).__name__}). Check source and digest.")
    print("Verified", target.name, args.sha256)


if __name__ == "__main__":
    main()
