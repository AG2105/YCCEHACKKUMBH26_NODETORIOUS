import argparse
import json
import sys
from pathlib import Path

from .engine import analyze
from .references import download, load


def canonical(result, analysis_id):
    from contracts.python.validate import validate_contract

    if not analysis_id.strip():
        raise ValueError("analysis ID required")
    sources = [
        {
            "database": s["database"],
            "datasetVersion": s["datasetVersion"],
            "url": s["url"],
            "recordId": "sha256:" + s["sha256"],
            "retrievedAt": s["retrievedAt"],
        }
        for s in result["sources"]
    ]
    warnings = [
        {
            "code": "ORA_ONLY",
            "message": "Research enrichment only. No disruption scores. See companion report for all p-values and BH q-values.",
        }
    ]
    if result["unmappedGenes"]:
        warnings.append(
            {"code": "UNMAPPED", "message": ", ".join(result["unmappedGenes"])}
        )
    payload = {
        "schemaVersion": "1.0.0",
        "analysisId": analysis_id,
        "graphVersion": "Reactome " + sources[0]["datasetVersion"],
        "sourceReferences": sources,
        "warnings": warnings,
        "pathways": [
            {
                "pathwayId": r["pathwayId"],
                "name": r["name"],
                "affectedGenes": r["affectedGenes"],
                "disruptionScore": None,
                "metricDefinition": "One-sided hypergeometric ORA, BH q <= 0.05. No disruption metric.",
                "mutationContributions": [],
                "propagatedNetworkScores": [],
                "uncertainty": None,
            }
            for r in result["pathways"]
            if r["qValue"] <= 0.05
        ],
    }
    if validate_contract("PathwayResult", payload):
        raise ValueError("Canonical PathwayResult validation failed")
    return payload


def parse_input(data):
    if isinstance(data, list):
        return data, None
    if (
        not isinstance(data, dict)
        or "genes" not in data
        or set(data) - {"genes", "universe"}
    ):
        raise ValueError(
            "Expected gene list or object with genes and optional universe"
        )
    if "universe" in data and not isinstance(data["universe"], list):
        raise ValueError("universe must be an array")
    return data["genes"], data.get("universe")


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("download")
    analysis = sub.add_parser("analyze")
    analysis.add_argument("--input", type=Path, required=True)
    analysis.add_argument("--output", type=Path, required=True)
    analysis.add_argument("--analysis-id")
    analysis.add_argument("--contract-output", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "download":
            ref = download()
            print(
                json.dumps(
                    {
                        "sources": ref.sources,
                        "approved": len(ref.approved),
                        "pathways": len(ref.pathways),
                    }
                )
            )
            return
        if (args.contract_output is None) != (args.analysis_id is None):
            raise ValueError("Use --analysis-id and --contract-output together")
        genes, universe = parse_input(
            json.loads(args.input.read_text(encoding="utf-8-sig"))
        )
        result = analyze(genes, load(), universe)
        files = [(args.output, result)]
        if args.contract_output:
            files.append((args.contract_output, canonical(result, args.analysis_id)))
        if len({path.resolve() for path, _ in files}) != len(files) or any(
            path.exists() for path, _ in files
        ):
            raise ValueError("Choose distinct new output paths")
        for path, report in files:
            with path.open("x", encoding="utf8") as stream:
                json.dump(report, stream, indent=2, allow_nan=False)
        print(
            json.dumps(
                {
                    "tested": result["testedPathways"],
                    "significant": sum(r["qValue"] <= 0.05 for r in result["pathways"]),
                    "unmapped": result["unmappedGenes"],
                }
            )
        )
    except (OSError, ValueError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
