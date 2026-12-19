"""Offline cohort checks. No patient-facing predictions."""
import gzip
import hashlib
import json
import struct
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import pandas as pd
from app.engines.resistance.population_model import integrate_populations
from app.schemas.simulation import Scenario
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction import DictVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline

GEO = "https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc={}&targ=gsm&form=text&view=brief"
FILES = {
    "GSE25055.txt": (GEO.format("GSE25055"), "332850d12f72a859ba81366dfca718b54eaa5838ed27be3b265ecca15549d47c"),
    "GSE25065.txt": (GEO.format("GSE25065"), "f2803cef70bd8147ec70641e279f566dda720aa6ba342a9872de5572ee902a0f"),
    "trial.rda": ("https://raw.githubusercontent.com/cran/INSPECTumours/master/data/example_data.rda",
                  "4f9f55575cf552b2066c4432db295e8c6070c30e2e5a323cf1ea5cb290f79a59"),
    "id.txt": ("https://cog.sanger.ac.uk/cosmic-signatures-production/documents/COSMIC_v3.6_ID_GRCh37.txt",
               "0dd53f8f18a7c7d8f631a128300b3f52fecbda99c29bcd3f66df1ed7b9f7579b"),
}


def verified(name):
    url, expected = FILES[name]
    path = Path(__file__).resolve().parents[1] / "tmp" / name
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(url, timeout=60) as stream:
            data = stream.read(2000000)
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Source checksum mismatch: " + name)
    if not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)
    return data


def cohort(name):
    features, targets, ids = [], [], set()
    samples = verified(name).decode().split("^SAMPLE = ")[1:]
    for sample in samples:
        key = sample.splitlines()[0]
        if key in ids:
            raise ValueError("Duplicate accession")
        ids.add(key)
        row = dict(line.split(" = ", 1)[1].split(": ", 1) for line in sample.splitlines()
                   if line.startswith("!Sample_characteristics_ch1 = ") and ": " in line)
        outcome = row.get("pathologic_response_pcr_rd")
        if outcome in ("RD", "pCR"):
            features.append({field: row[field] for field in (
                "er_status_ihc", "pr_status_ihc", "clinical_t_stage", "clinical_nodal_status", "grade")})
            targets.append(int(outcome == "RD"))
    return features, np.array(targets), ids


def response():
    x, y, train = cohort("GSE25055.txt")
    test, truth, validation = cohort("GSE25065.txt")
    if train & validation:
        raise ValueError("Sample overlap")
    model = CalibratedClassifierCV(make_pipeline(DictVectorizer(), LogisticRegression(max_iter=500)),
                                   method="sigmoid", cv=5)
    p = model.fit(x, y).predict_proba(test)[:, 1]
    return {"endpoint": "Residual disease after combination therapy", "discovery": len(y),
                "validation": len(truth), "missingOutcome": len(train)+len(validation)-len(y)-len(truth),
                "observed": float(truth.mean()), "predicted": float(p.mean()), "auc": roc_auc_score(truth, p),
                "brier": brier_score_loss(truth, p),
                "prevalenceBrier": brier_score_loss(truth, np.full(len(p), y.mean()))}


def volumes():
    # Only the digest-locked RDX3 table above. Decode its six XDR vectors without running R.
    data = gzip.decompress(verified("trial.rda"))
    offset = 64
    columns = {}
    for name in ("study", "group", "treatment", "animal", "day", "volume"):
        kind, n = struct.unpack_from(">ii", data, offset)
        offset += 8
        if n != 1462 or kind not in (13, 14, 16):
            raise ValueError("Unexpected table format")
        if kind == 16:
            values = []
            for _ in range(n):
                size = struct.unpack_from(">i", data, offset + 4)[0]
                offset += 8
                values.append(data[offset:offset+size].decode())
                offset += size
        else:
            dtype = np.dtype(">i4" if kind == 13 else ">f8")
            values = np.frombuffer(data, dtype, n, offset).astype(float)
            offset += dtype.itemsize * n
        columns[name] = values
    return pd.DataFrame(columns)


def forecast(days, values, recent=False):
    if len(days) < 3 or np.any(np.diff(days) <= 0) or np.any(values <= 0):
        raise ValueError("Require ordered positive measurements")
    rate = np.polyfit(days[:-1], np.log(values[:-1]), 1)[0]
    if recent:
        rate = np.log(values[-2]/values[-3]) / (days[-2]-days[-3])
    scenario = Scenario(
        clones=[{"clone_id": "bulk", "role": "ambiguous", "parent_id": None, "fraction": 1,
                     "mutation_indices": [], "confidence": None}],
        parameters=[{"clone_id": "bulk", "agent": "observed", "provenance": "simulated", "rate_per_day": rate}],
        schedules={"study": [{"agent": "observed", "days": days[-1]-days[-2]}]},
    )
    return float(values[-2] * integrate_populations(scenario, "study")[1][-1, 0])


def longitudinal():
    errors, baseline, recent = [], [], []
    table = volumes()
    groups = table.groupby(["study", "group", "treatment", "animal"])
    for _, group in groups:
        days, values = group.sort_values("day")[["day", "volume"]].to_numpy().T
        if len(days) < 3 or not np.isfinite(values).all() or min(values) <= 0:
            continue
        errors.append(abs(forecast(days, values) - values[-1]))
        recent.append(abs(forecast(days, values, recent=True) - values[-1]))
        baseline.append(abs(values[-2] - values[-1]))
    return {"rows": len(table), "tested": len(errors), "excluded": len(groups)-len(errors),
                "recentMaeMm3": float(np.mean(recent)), "maeMm3": float(np.mean(errors)), "lastValueMaeMm3": float(np.mean(baseline))}


def ordering():
    """Test a necessary ancestry condition on dual copy-neutral loci."""
    from itertools import combinations

    root = Path(__file__).resolve().parents[1]
    raw = (root/"data/validation/clonal/aml_clusters.tsv").read_bytes()
    manifest = json.loads((root/"evaluation/public_data_sources.json").read_text())
    if hashlib.sha256(raw).hexdigest() != manifest["aml_clusters.tsv"]["sha256"]:
        raise ValueError("AML checksum mismatch")
    import io
    df = pd.read_csv(io.BytesIO(raw), sep="\t")
    usable = df[(df.adequateDepth == 1) & (df.cluster > 0)
                & (df["AML28 Tumor.cleancn"] == 2) & (df["AML28 Relapse.cleancn"] == 2)]
    centers = usable.groupby("cluster")[["AML28 Tumor.vaf", "AML28 Relapse.vaf"]].median()
    pairs = list(combinations(centers.to_numpy(), 2))
    crossed = sum(int(np.prod(a-b) < 0) for a,b in pairs)
    return {"loci": len(usable), "clusters": len(centers), "pairs": len(pairs),
                "reversedMedianOrdering": crossed, "ancestryValidated": False}


if __name__ == "__main__":
    print(json.dumps({"response": response(), "longitudinal": longitudinal(), "ordering": ordering()}, allow_nan=False, indent=2))
