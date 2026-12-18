import argparse
import json
import sys
from pathlib import Path

from .dataset import prepare


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("download")
    for name in ("predict", "explain", "coefficients", "template"):
        action = commands.add_parser(name)
        if name in ("predict", "explain"):
            action.add_argument("--input", type=Path, required=True)
        action.add_argument("--output", type=Path)
    command = commands.add_parser("evaluate")
    command.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.command == "download":
        print(json.dumps(prepare(download=True), indent=2))
        return
    if args.command != "evaluate":
        from .inference import (
            explain,
            inspect_coefficients,
            predict,
            template,
            unique_keys,
        )

        try:
            if args.command in ("predict", "explain"):
                record = json.loads(
                    args.input.read_text(encoding="utf-8-sig"),
                    object_pairs_hook=unique_keys,
                )
                result = (
                    predict(record) if args.command == "predict" else explain(record)
                )
            else:
                result = (
                    template() if args.command == "template" else inspect_coefficients()
                )
            text = json.dumps(result, indent=2, allow_nan=False)
            if args.output:
                with args.output.open("x", encoding="utf8") as stream:
                    stream.write(text + "\n")
            else:
                print(text)
        except (OSError, ValueError) as exc:
            print(
                json.dumps(
                    {"error": str(exc), "warnings": getattr(exc, "warnings", [])}
                ),
                file=sys.stderr,
            )
            sys.exit(2)
        return
    from .baseline import evaluate

    if args.output.exists():
        parser.error("Use a new output directory")
    results, split = evaluate()
    args.output.mkdir(parents=True)
    for name, data in [("evaluation", results), ("split", split)]:
        (args.output / f"{name}.json").write_text(
            json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf8"
        )
    print(json.dumps({k: v["test"] for k, v in results["models"].items()}, indent=2))


if __name__ == "__main__":
    main()
