"""Independent published-data audit with no invented purity, timing or clone truth."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import adjusted_rand_score

from app.engines.clonal.clustering import cluster
from app.engines.resistance.assays import relative_population_summary
from app.engines.resistance.population_model import integrate_populations
from app.schemas.simulation import Scenario


def replicate_check(measurements):
    """Predict one held-out replicate per group in normalized assay time."""
    errors = []
    for group in measurements:
        treated = group["treatedPopulations"]
        control = group["controlPopulations"]
        ids = group["biologicalReplicates"]
        if len(set(ids)) < 2:
            continue
        held = max(ids)
        training = [i for i, key in enumerate(ids) if key != held]
        testing = [i for i, key in enumerate(ids) if key == held]

        def estimate(indices):
            return relative_population_summary(
                [control[i] for i in indices], [treated[i] for i in indices],
            )

        # One model time unit represents the entire assay, with no calendar conversion.
        scenario = Scenario(
            clones=[dict(clone_id="culture", role="ambiguous", parent_id=None,
                         fraction=1, mutation_indices=[], confidence=None)],
            parameters=[dict(clone_id="culture", agent="relative", provenance="simulated",
                             rate_per_day=estimate(training)["meanLogRatio"])],
            schedules={"endpoint": [dict(agent="relative", days=1)]},
        )
        _, trajectory = integrate_populations(scenario, "endpoint")
        errors.append(abs(float(trajectory[-1, 0]) - estimate(testing)["ratio"]))
    return {"heldOutGroups": len(errors), "excludedGroups": len(measurements)-len(errors),
            "meanAbsoluteRatioError": float(np.mean(errors)) if errors else None,
            "scope": "Last sorted replicate ID per group held out. Normalized endpoint only.",
            "calendarTimeValidated": False}


def run(directory: Path, seed: int = 42) -> dict:
    specification = json.loads((Path(__file__).parent / "public_data_sources.json").read_text())
    for name, record in specification.items():
        data = (directory / name).read_bytes()
        if len(data) != record["bytes"] or hashlib.sha256(data).hexdigest() != record["sha256"]:
            raise ValueError("Validation input does not match pinned source")
    table = pd.read_csv(directory / "aml_clusters.tsv", sep="\t")
    column = "AML28 Tumor.vaf"
    valid = (
        pd.to_numeric(table["cluster"], errors="coerce").notna()
        & (pd.to_numeric(table["cluster"], errors="coerce") > 0)
        & (pd.to_numeric(table["AML28 Tumor.cleancn"], errors="coerce") == 2)
        & (pd.to_numeric(table["adequateDepth"], errors="coerce") == 1)
    )
    included = table.loc[valid].copy()
    values = included[column].to_numpy(dtype=float) / 100
    if not len(values) or not np.isfinite(values).all() or (values < 0).any() or (values > 1).any():
        raise ValueError("No usable published VAF measurements")
    predicted = cluster(values.tolist(), seed)
    reference = included["cluster"].astype(str).tolist()
    # This comparison is VAF grouping against a published model, never patient CCF truth.
    aml = {
        "sourceRows": len(table), "includedRows": len(included),
        "excludedRows": len(table)-len(included),
        "referenceClusters": len(set(reference)), "estimatedClusters": len(set(predicted)),
        "adjustedRandAgreement": float(adjusted_rand_score(reference, predicted)),
        "seed": seed, "inputUnit": "variant allele fraction",
        "scope": "Single-sample VAF clustering agreement with published multisample SciClone labels",
        "ccfInferenceValidated": False,
        "limitations": [
            "No measured purity or mutation multiplicity supplied; no CCF values invented",
            "Published reference is a model-derived assignment, not biological ground truth",
            "Only labelled, adequate-depth, tumour clean-CN=2 rows retained, without tuning",
        ],
    }
    assays = pd.read_csv(directory / "heiser_taxol.tsv", sep="\t")
    # Exclude the source's explicitly nonmalignant NM cell lines.
    cancer = assays.loc[assays["ClinSubtype"] != "NM"]
    measurements = []
    invalid = 0
    for keys, rows in cancer.groupby(["CellLine", "DrugName", "concentration"], sort=True):
        control = rows["cell_count__ctrl"].astype(float).tolist()
        treated = rows["cell_count"].astype(float).tolist()
        try:
            estimate = relative_population_summary(control, treated)
        except ValueError:
            invalid += len(rows)
            continue
        independent_ratio = float(np.exp(np.mean(np.log(np.array(treated)/np.array(control)))))
        if not np.isclose(estimate["ratio"], independent_ratio, rtol=1e-12):
            raise ValueError("Paired ratio disagrees with independent calculation")
        measurements.append({
            "cellLine": str(keys[0]), "drugName": str(keys[1]),
            "concentrationAsPublished": float(keys[2]),
            "concentrationUnit": None, "durationDays": None,
            "controlPopulations": control, "treatedPopulations": treated,
            "initialPopulations": rows["cell_count__time0"].astype(float).tolist(),
            "biologicalReplicates": rows["BiolReplicate"].astype(str).tolist(),
            "treatedControlRatio": estimate["ratio"],
            "replicateInterval": [estimate["lower"], estimate["upper"]],
            "sourceFile": "heiser_taxol.tsv",
            "sha256": specification["heiser_taxol.tsv"]["sha256"],
            "patientCloneMapping": None,
            "rateCalibrationReady": False,
        })
    # Raw biological measurements remain in ignored local storage.
    (directory / "verified_drug_measurements.json").write_text(
        json.dumps(measurements, indent=2, allow_nan=False), encoding="utf-8",
    )
    drug = {
        "sourceRows": len(assays), "cancerRows": len(cancer),
        "excludedNonmalignantRows": len(assays)-len(cancer),
        "excludedInvalidRows": invalid, "doseCellLineGroups": len(measurements),
        "cellLines": len({row["cellLine"] for row in measurements}),
        "allRatiosIndependentlyChecked": True,
        "scope": "Published cell-line paired population measurements, not patient-clone predictions",
        "limitations": [
            "Duration and concentration units absent from selected table remain null",
            "Cell-line observations are not assigned to patient clones",
            "No clinical resistance probabilities or per-day rates inferred",
            "Provider companion data verified by pinned bytes and hashes, not independently repeated assays",
        ],
    }
    return {
        "synthetic": False, "sources": specification,
        "clonality": aml, "drugResponse": drug, "simulation": replicate_check(measurements),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    root = Path(__file__).resolve().parents[1]
    parser.add_argument("--directory", type=Path, default=root / "data/validation/clonal")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    result = run(args.directory, args.seed)
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
    print(json.dumps({key: value for key, value in result.items() if key != "sources"}, indent=2))
