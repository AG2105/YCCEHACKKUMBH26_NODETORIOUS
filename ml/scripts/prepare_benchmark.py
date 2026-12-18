"""Join approved labels with actual exported report-derived feature tables.

Input labels: sampleId,patientId,cohortId,label. Input features: sampleId plus
actual gene_*,sig_*,path_* columns. Missing labels are rejected, never generated.
"""
import argparse
from pathlib import Path

import pandas as pd


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--labels", type=Path, required=True)
    parser.add_argument("--features", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    labels, features = pd.read_csv(args.labels), pd.read_csv(args.features)
    if set(labels) != {"sampleId", "patientId", "cohortId", "label"} or not all(c == "sampleId" or c.startswith(("gene_", "sig_", "path_")) for c in features):
        raise ValueError("Invalid table fields")
    result = labels.merge(features, on="sampleId", validate="one_to_one", how="outer", indicator=True)
    if not (result["_merge"] == "both").all():
        raise ValueError("Unmatched features or labels")
    with args.output.open("x") as stream:
        result.drop(columns="_merge").to_csv(stream, index=False)


if __name__ == "__main__":
    main()
