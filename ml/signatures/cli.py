import argparse
import json
from pathlib import Path

from pyfaidx import FastaIndexingError, FastaNotFoundError

from .benchmark import benchmark
from .cosmic_loader import load
from .decomposition import fit
from .input_parser import check_context, records
from .sbs96 import BUILDS, profile


def analyze(path, build, fasta, fasta_build, sample_id=None, *, sequencing_type=None, sparse=False, select=False):
    if build != fasta_build:
        raise ValueError("FASTA build must match sample")
    reference = load(build)
    context = {}
    check_context(sequencing_type, context)
    counts, audit = profile(records(path, build, context), fasta, build)
    result = fit(counts, reference, sparse=sparse, select=select)
    if not context.get("sequencingType"):
        result["qualityWarnings"].append("Sequencing type unknown. Genome reference assumes WGS.")
    result["sequencingType"] = context.get("sequencingType")
    if audit["rejected"]:
        result["qualityWarnings"].append("Rejected alleles. See audit.rejected.")
    return dict(sampleId=sample_id or str(context.get("sampleId") or path.stem), audit=audit, **result)


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    analysis = commands.add_parser("analyze")
    analysis.add_argument("--input", required=True, type=Path)
    analysis.add_argument("--sample-id")
    analysis.add_argument("--sequencing-type", choices=["WGS"])
    analysis.add_argument("--analysis-id", help="emit canonical SignatureResult for this analysis")
    analysis.add_argument("--fasta", required=True, type=Path)
    analysis.add_argument("--fasta-build", required=True, choices=BUILDS)
    analysis.add_argument("--genome-build", required=True, choices=BUILDS)
    evaluation = commands.add_parser("benchmark")
    evaluation.add_argument("--seed", type=int, default=42)
    evaluation.add_argument("--genome-build", choices=BUILDS, default="GRCh38")
    for command in (analysis, evaluation):
        methods = command.add_mutually_exclusive_group()
        methods.add_argument("--sparse", action="store_true")
        methods.add_argument("--select", action="store_true", help="Forward multinomial fit")
        command.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "benchmark":
            result = benchmark(args.seed, args.genome_build, sparse=args.sparse, select=args.select)
        else:
            result = analyze(args.input, args.genome_build, args.fasta, args.fasta_build, args.sample_id,
                             sequencing_type=args.sequencing_type, sparse=args.sparse, select=args.select)
            if args.analysis_id is not None:
                from .schemas import signature_result
                result = signature_result(result, args.analysis_id)
        payload = json.dumps(result, allow_nan=False, indent=2)
        with args.output.open("x", encoding="utf-8") as file:
            file.write(payload)
        if "summary" in result:
            print(json.dumps(result["summary"]))
    except (ValueError, OSError, RuntimeError, FastaIndexingError, FastaNotFoundError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
