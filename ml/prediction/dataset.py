"""Pin the open cBioPortal METABRIC export, then assemble one record per patient."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

from ml.pathways.references import load as load_annotations

DATA = Path(__file__).parent / "data"
REVISION = "86690e1ed9752b1dcd50b5657f5f05eafa4b6b78"
ROOT = f"cBioPortal/datahub/{REVISION}/public/brca_metabric/"
HASHES = {
    "data_gene_panel_matrix.txt": "4d4e921e810c442d4638a18d1e32414e3feefa79cdc8171a1be46ed133e408e8",
    "data_clinical_sample.txt": "9a2291e065e2a0a5337b4eaeb09836e70b1bc3e1ed17714a013b53515697e6dc",
    "data_clinical_patient.txt": "2a6bbadc6e4b2b07c0505559d438da959fc5c9aba55c7194abc394e2d6454995",
    "data_mutations.txt": "e8b9386b8f0a8f71de1e24ef1180de965705ee7f8a86ff414298dde3f66a1a12",
    "cases_sequenced.txt": "7666b474b705fa5e18978106331b126d0e9473ebfaec4e9f854db3e64437de2d",
    "panel.json": "e51994281e7c2502cfdc831139d5a1f579826682772b5e6f20e761c1908208f2",
}
CLASSES = {"Basal", "Her2", "LumA", "LumB", "Normal", "claudin-low"}
SPLITS = {"1": "train", "2": "train", "3": "train", "4": "test", "5": "validation"}
INCLUDED = {
    "Missense_Mutation",
    "Nonsense_Mutation",
    "Frame_Shift_Del",
    "Frame_Shift_Ins",
    "Splice_Site",
    "In_Frame_Del",
    "In_Frame_Ins",
    "Nonstop_Mutation",
    "Translation_Start_Site",
}
TEN = (
    "PIK3CA",
    "AKT1",
    "ERBB2",
    "ERBB3",
    "EGFR",
    "KRAS",
    "NRAS",
    "HRAS",
    "BRAF",
    "ALK",
)
PATHWAYS = ("R-HSA-109581", "R-HSA-1640170", "R-HSA-73894", "R-HSA-9006934")


def source(name):
    if name == "panel.json":
        return "https://www.cbioportal.org/api/gene-panels/METABRIC_173"
    if name == "cases_sequenced.txt":
        return f"https://raw.githubusercontent.com/{ROOT}case_lists/{name}"
    return f"https://media.githubusercontent.com/media/{ROOT}{name}"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def panel(raw):
    doc = json.loads(raw)
    if doc["genePanelId"] != "METABRIC_173":
        raise ValueError("Wrong gene panel")
    return sorted(g["hugoGeneSymbol"] for g in doc["genes"])


def verify(name, raw):
    content = "\n".join(panel(raw)).encode() if name == "panel.json" else raw
    if sha(content) != HASHES[name]:
        raise ValueError(f"Unexpected release or checksum for {name}")


def prepare(download=False, directory=DATA):
    directory.mkdir(parents=True, exist_ok=True)
    files = {}
    for name, pin in HASHES.items():
        path = directory / name
        if not path.exists():
            if not download:
                raise FileNotFoundError(
                    f"Missing {name}. Run python -m ml.prediction.cli download"
                )
            with urlopen(source(name), timeout=120) as response:
                raw = response.read()
            verify(name, raw)
            with TemporaryDirectory(dir=directory) as staging:
                tmp = Path(staging) / name
                tmp.write_bytes(raw)
                tmp.replace(path)
        raw = path.read_bytes()
        verify(name, raw)
        files[name] = {
            "url": source(name),
            "sha256": sha(raw),
            "pin": pin,
            "localFileTimeUTC": datetime.fromtimestamp(
                path.stat().st_mtime, UTC
            ).isoformat(),
        }
    return files


def rows(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(
            (line for line in stream if not line.startswith("#")), delimiter="\t"
        )


def index(items, key):
    lookup = {}
    for item in items:
        value = item[key]
        if not value or value in lookup:
            raise ValueError(f"Missing or duplicate {key}")
        lookup[value] = item
    return lookup


@dataclass(frozen=True)
class Patient:
    patient: str
    sample: str
    cohort: str
    subtype: str
    genes: frozenset[str]


def assign(records):
    patients = {}
    for record in sorted(records, key=lambda item: item.sample):
        if record.cohort not in SPLITS or record.subtype not in CLASSES:
            raise ValueError("Unknown cohort or subtype")
        previous = patients.setdefault(record.patient, record)
        if (previous.cohort, previous.subtype) != (record.cohort, record.subtype):
            raise ValueError("Conflicting patient labels or cohorts")
    return {
        key: [p for p in patients.values() if SPLITS[p.cohort] == key]
        for key in ("train", "validation", "test")
    }


def load():
    files = prepare()
    ref = load_annotations()
    assayed = set(panel((DATA / "panel.json").read_bytes()))
    samples = index(rows("data_clinical_sample.txt"), "SAMPLE_ID")
    patients = index(rows("data_clinical_patient.txt"), "PATIENT_ID")
    matrix = index(rows("data_gene_panel_matrix.txt"), "SAMPLE_ID")
    eligible = {s for s, r in matrix.items() if r["mutations"] == "METABRIC_173"}
    cases = set(
        (DATA / "cases_sequenced.txt").read_text().split("case_list_ids:")[1].split()
    )
    if eligible != cases or not eligible <= samples.keys():
        raise ValueError("Sequencing lists disagree")
    variants = defaultdict(set)
    observed = set()
    raw_samples = set()
    for row in rows("data_mutations.txt"):
        sample, gene = row["Tumor_Sample_Barcode"], row["Hugo_Symbol"]
        if row["NCBI_Build"] != "GRCh37" or sample not in eligible:
            raise ValueError("Unexpected MAF build or unconfirmed sequencing")
        observed.add(gene)
        raw_samples.add(sample)
        if (
            row["Variant_Classification"] in INCLUDED
            and gene in assayed
            and gene in ref.approved
        ):
            variants[sample].add(gene)
    # Fixed cross-release exclusion, independent of split-specific event frequencies.
    available = sorted(
        (assayed & ref.approved) - {"ADGRA2", "AFDN", "H2BC4", "KMT2D", "LARGE1"}
    )
    if not set(TEN) <= set(available):
        raise ValueError("Missing baseline genes")
    excluded = Counter()
    records = []
    for sample, row in samples.items():
        patient = row["PATIENT_ID"]
        clinical = patients[patient]
        label = clinical["CLAUDIN_SUBTYPE"]
        if sample not in eligible or row["SAMPLE_TYPE"] != "Primary":
            excluded["notConfirmedPrimaryPanel"] += 1
        elif label not in CLASSES:
            excluded[label or "missing"] += 1
        else:
            records.append(
                Patient(
                    patient,
                    sample,
                    clinical["COHORT"],
                    label,
                    frozenset(variants[sample]),
                )
            )
    groups = assign(records)
    audit = {
        "revision": REVISION,
        "files": files,
        "references": ref.sources,
        "samples": len(samples),
        "patients": len(patients),
        "sequenced": len(eligible),
        "excluded": dict(excluded),
        "unmatchedMAF": sorted(observed - set(available)),
        "unusedPanel": sorted(assayed - set(available)),
        "retainedWithoutMAF": sum(p.sample not in raw_samples for p in records),
        "retainedNoFeatures": sum(not p.genes for p in records),
        "repeatRowsDropped": len(records) - sum(map(len, groups.values())),
    }
    sets = {key: sorted(ref.pathways[key][1] & set(available)) for key in PATHWAYS}
    return groups, available, sets, audit
