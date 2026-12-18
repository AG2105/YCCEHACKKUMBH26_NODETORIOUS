import argparse
import json
import sys
from pathlib import Path

from .dataset import prepare


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("download")
    for name in ("predict", "explain", "counterfactual", "coefficients", "template"):
        action = commands.add_parser(name)
        if name in ("predict", "explain", "counterfactual"):
            action.add_argument("--input", type=Path, required=True)
        if name in ("explain", "counterfactual"):
            action.add_argument("--contract-output", type=Path)
        if name == "counterfactual":
            action.add_argument("--max-edits", type=int, default=3)
            action.add_argument("--candidates", nargs="*")
            action.add_argument("--immutable", nargs="*", default=[])
        action.add_argument("--output", type=Path)
    command = commands.add_parser("evaluate")
    command.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.command == "download":
        print(json.dumps(prepare(download=True), indent=2))
        return
    if args.command != "evaluate":
        from .inference import (
            inspect_coefficients,
            predict,
            template,
            unique_keys,
        )

        try:
            contract_path = getattr(args, "contract_output", None)
            if contract_path and (
                contract_path.exists()
                or (args.output and args.output.resolve() == contract_path.resolve())
            ):
                raise ValueError("Choose distinct new output files")
            if args.command in ("predict", "explain", "counterfactual"):
                record = json.loads(
                    args.input.read_text(encoding="utf-8-sig"),
                    object_pairs_hook=unique_keys,
                )
                if args.command == "predict":
                    result = predict(record)
                elif args.command == "explain":
                    from .explanation_contract import explain_with_contract

                    result, contract = explain_with_contract(record)
                else:
                    from .counterfactual import counterfactual

                    result = counterfactual(
                        record,
                        max_edits=args.max_edits,
                        candidates=args.candidates,
                        immutable=args.immutable,
                    )
                    contract = result["contract"]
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
            if contract_path:
                with contract_path.open("x", encoding="utf8") as stream:
                    json.dump(contract, stream, allow_nan=False, indent=2)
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
