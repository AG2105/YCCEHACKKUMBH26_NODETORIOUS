"""Start both canonical ML services with one command; no downloads at startup."""
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]


def main():
    load_dotenv(ROOT / "ml/.env")
    env = os.environ.copy()
    env["PYTHONPATH"] = os.pathsep.join([str(ROOT / "ml"), str(ROOT), env.get("PYTHONPATH", "")])
    # Small matrices and per-sample models are faster without BLAS oversubscription.
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
        env.setdefault(key, "1")
    for build, name in (("GRCh38", "hg38"), ("GRCh37", "hg19")):
        path = ROOT / f"ml/data/reference/genome/{name}.fa"
        if path.is_file() and Path(str(path) + ".fai").is_file():
            env.setdefault(f"REFERENCE_FASTA_{build.upper()}", str(path))
    children = []

    def stop(*_args):
        for child in children:
            if child.poll() is None:
                child.terminate()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        for app, port in (("scientific_main", "8001"), ("clonal_main", "8002")):
            children.append(subprocess.Popen([
                sys.executable, "-m", "uvicorn", f"app.{app}:app", "--host", "127.0.0.1",
                "--port", env.get(f"ML_{'SCIENTIFIC' if port == '8001' else 'CLONAL'}_PORT", port),
                "--no-access-log",
            ], cwd=ROOT / "ml", env=env))
        while all(child.poll() is None for child in children):
            time.sleep(.25)
        return next((child.returncode for child in children if child.returncode), 0)
    finally:
        stop()
        for child in children:
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


if __name__ == "__main__":
    sys.exit(main())
