import argparse
from urllib.request import urlopen

from ml.signatures.cosmic_loader import MANIFEST, load, location


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--genome-build", choices=MANIFEST["sha256"], default="GRCh38")
    build = parser.parse_args().genome_build
    path = location(build)
    try:
        if not path.exists():
            with urlopen(MANIFEST["base"] + path.name, timeout=60) as response:
                data = response.read()
            load(build, data)
            with path.open("xb") as file:
                file.write(data)
        print(path, load(build)[1].shape)
    except (ValueError, OSError) as exc:
        parser.error(f"COSMIC unavailable: {exc}")


if __name__ == "__main__":
    main()
