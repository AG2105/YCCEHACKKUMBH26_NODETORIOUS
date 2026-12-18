"""Standalone inference for the experimental targeted-panel comparison."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.special import expit
from scipy.stats import hypergeom

VERSION = "0.2.0-research"
ASSAY = "METABRIC_173"
ARTIFACT = Path(__file__).with_name("competition-panel-0.2.0-research.json")


def features(gene_sets, spec, columns):
    genes = spec["genes"]
    eligible = set(genes)
    if any(set(row) - eligible for row in gene_sets):
        raise ValueError(
            "Mutation symbols must belong to the approved 168-gene assay footprint"
        )
    indicators = np.array(
        [[gene in row for gene in genes] for row in gene_sets], dtype=float
    )
    indices = {gene: i for i, gene in enumerate(genes)}
    burden = indicators.sum(axis=1)
    vectors = []
    for column in columns:
        kind, key = column.split(":", 1)
        if kind == "gene":
            values = indicators[:, indices[key]]
        elif kind in {"direct", "ora"}:
            members = spec["pathways"][key]
            values = indicators[:, [indices[g] for g in members]].sum(axis=1)
            if kind == "ora":
                values = -hypergeom.logsf(
                    values - 1, len(genes), len(members), burden
                ) / np.log(10)
        else:
            numerator = indicators @ np.asarray(spec["networks"][kind][key])
            values = np.divide(
                numerator, burden, out=np.zeros(len(burden)), where=burden > 0
            )
        vectors.append(values)
    return np.column_stack(vectors) if vectors else np.empty((len(indicators), 0))


def raw_scores(x, model):
    z = (x - model["mean"]) / model["scale"]
    if model["kind"] == "linear":
        return z @ model["coefficients"] + model["intercept"]
    scores = np.full(len(z), model["intercept"])
    for tree in model["trees"]:
        feature, threshold = tree["feature"], tree["threshold"]
        for row, vector in enumerate(z.astype(np.float32)):
            node = 0
            while tree["left"][node] != -1:
                node = (
                    tree["left"][node]
                    if float(vector[feature[node]]) <= threshold[node]
                    else tree["right"][node]
                )
            scores[row] += model["learningRate"] * tree["value"][node]
    return scores


@lru_cache(maxsize=2)
def _verified_bytes(raw, expected_sha256):
    if hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ValueError("Experimental model checksum mismatch")
    if json.loads(raw)["modelVersion"] != VERSION:
        raise ValueError("Unsupported experimental model version")
    return raw


def load(path, *, expected_sha256):
    """Validate exact bytes and return caller-owned values."""
    return json.loads(_verified_bytes(Path(path).read_bytes(), expected_sha256))


def predict(mutated_genes, *, assay, artifact):
    """Score one confirmed callable panel sample from an already loaded artifact."""
    if (
        assay != ASSAY
        or artifact["assay"] != ASSAY
        or artifact["modelVersion"] != VERSION
    ):
        raise ValueError(
            "Expected the verified METABRIC_173 assay and experimental model version"
        )
    if isinstance(mutated_genes, str) or mutated_genes is None:
        raise ValueError(
            "Provide a collection of affected genes from a sequenced sample"
        )
    matrix = features(
        [set(mutated_genes)], artifact["featureSpec"], artifact["featureOrder"]
    )
    probability = float(
        expit(raw_scores(matrix, artifact["model"])[0] + artifact["calibrationOffset"])
    )
    return {
        "modelVersion": VERSION,
        "basalProbability": probability,
        "threshold": artifact["threshold"],
        "predictedClass": "Basal" if probability >= artifact["threshold"] else "Other",
        "researchOnly": True,
    }
