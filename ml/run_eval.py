import argparse
import importlib
import time
import tracemalloc
from pathlib import Path

from app.utils.reproducibility import seed_all


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a held-out evaluation")
    parser.add_argument("task", choices=("signatures", "prediction", "clones", "ablation"))
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    if not args.manifest.is_file():
        parser.error("Missing split manifest")
    name = "ablation" if args.task == "ablation" else "evaluate_" + args.task
    module = importlib.import_module("evaluation." + name)
    seed = seed_all()
    start = time.perf_counter()
    tracemalloc.start()
    try:
        print(module.run(args.manifest, seed))
    except NotImplementedError as exc:
        parser.exit(2, f"Evaluation pending: {exc}\n")
    finally:
        print("Seconds", time.perf_counter() - start)
        print("Peak traced Python bytes", tracemalloc.get_traced_memory()[1])
        tracemalloc.stop()


if __name__ == "__main__":
    main()
