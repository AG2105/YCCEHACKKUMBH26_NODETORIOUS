"""Independent published VAF-clustering comparison, without assumed purity."""
import hashlib
import json
from pathlib import Path

import pandas as pd
from sklearn.metrics import adjusted_rand_score

from app.services.joint_clonality import cluster_vectors


def run():
    root = Path(__file__).resolve().parents[1]
    path = root/"data/validation/clonal/aml_clusters.tsv"
    spec = json.loads((root/"evaluation/public_data_sources.json").read_text())["aml_clusters.tsv"]
    if hashlib.sha256(path.read_bytes()).hexdigest() != spec["sha256"]:
        raise ValueError("Unverified AML input")
    table = pd.read_csv(path, sep="\t")
    keep = ((table.cluster > 0) & (table.adequateDepth == 1)
            & (table["AML28 Tumor.cleancn"] == 2) & (table["AML28 Relapse.cleancn"] == 2))
    values = table.loc[keep, ["AML28 Tumor.vaf", "AML28 Relapse.vaf"]].to_numpy()/100
    labels = cluster_vectors(values)
    return {"sourceSha256": spec["sha256"], "mutations": len(values), "samples": 2,
            "estimatedGroups": len(set(labels)), "referenceGroups": int(table.loc[keep,"cluster"].nunique()),
            "adjustedRandAgreement": adjusted_rand_score(table.loc[keep,"cluster"],labels),
            "scope": "Primary-relapse VAF clustering versus published SciClone labels",
            "patientCCFValidated": False, "ancestryGroundTruthValidated": False}


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
