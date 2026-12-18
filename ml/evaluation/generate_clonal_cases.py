"""Generate deidentified synthetic read-count cases and separate truth labels."""
import argparse
import json
from copy import deepcopy
from pathlib import Path

import numpy as np


def generate(destination: Path, seed: int = 731, cases: int = 6) -> Path:
    if not 1 <= cases <= 100:
        raise ValueError("Expected 1..100 synthetic cases")
    destination.mkdir(parents=True, exist_ok=False)
    root = Path(__file__).resolve().parents[2]
    prototype = json.loads((
        root / "contracts/fixtures/ProfileAnalysisRequest.valid.json"
    ).read_text(encoding="utf-8"))
    rng = np.random.default_rng(seed)
    manifest = {"synthetic": True, "seed": seed, "cases": []}
    for case in range(cases):
        request = deepcopy(prototype)
        profile = request["profile"]
        sample = profile["sampleMetadata"][0]
        purity = float(rng.uniform(.65, .95))
        sample["tumourPurity"] = purity
        sample["sampleId"] = f"synthetic-sample-{case}"
        sample["caseId"] = profile["caseId"] = f"synthetic-case-{case}"
        request["analysisId"] = f"synthetic-analysis-{case}"
        sample["metadata"]["clonality"] = {"mutationMultiplicities": {}}
        rows, truth = [], {}
        for index, prevalence in enumerate([.85]*24 + [.17]*12):
            row = deepcopy(profile["mutations"][0])
            cn = int(rng.choice([2, 3]))
            depth = int(rng.integers(900, 1600))
            expected_vaf = purity * prevalence / (purity*cn + (1-purity)*2)
            alternate = int(rng.binomial(depth, expected_vaf))
            row.update(
                mutationId=f"synthetic-{case}-{index}", sampleId=sample["sampleId"],
                totalCopyNumber=cn, minorCopyNumber=1,
                totalReadDepth=depth, alternateReadCount=alternate,
                referenceReadCount=depth-alternate, vaf=alternate/depth,
            )
            sample["metadata"]["clonality"]["mutationMultiplicities"][row["mutationId"]] = 1
            rows.append(row)
            truth[row["mutationId"]] = "high" if index < 24 else "low"
        profile["mutations"], profile["copyNumberSegments"] = rows, []
        profile["dataQuality"].update(recordCount=len(rows), acceptedCount=len(rows))
        filename = f"case-{case}.json"
        (destination / filename).write_text(json.dumps(request, indent=2), encoding="utf-8")
        manifest["cases"].append({"request": filename, "truth": truth})
    path = destination / "manifest.json"
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--seed", type=int, default=731)
    parser.add_argument("--cases", type=int, default=6)
    args = parser.parse_args()
    print(generate(args.destination, args.seed, args.cases))
