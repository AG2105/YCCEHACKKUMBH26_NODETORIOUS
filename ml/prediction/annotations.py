"""Phase 4 accounting and optional Reactome annotation of observed contributions."""

from math import fsum

from scipy.special import expit

from ml.pathways.references import DATA, load

NOTICE = (
    "Research only. Binary model arithmetic cannot establish biological feasibility, "
    "causality, treatment effects, resistance, prognosis or diagnosis."
)


def summarize(contributions, reference):
    pathways = []
    mapped = set()
    for identifier, (name, members) in sorted(reference.pathways.items()):
        genes = sorted(members.intersection(contributions))
        if genes:
            mapped.update(genes)
            pathways.append(
                {
                    "pathwayId": identifier,
                    "name": name,
                    "genes": genes,
                    "overlap": len(genes),
                    "logOddsSum": fsum(contributions[g] for g in genes),
                }
            )
    return {
        "sources": reference.sources,
        "pathways": pathways,
        "unmappedGenes": sorted(contributions.keys() - mapped),
        "method": "Overlapping Reactome membership only. No enrichment test. Never sum across pathways.",
    }


def details(model, record, logit, warnings):
    rows = []
    for gene, b in zip(model["features"], model["coefficients"], strict=True):
        x = record["features"][gene]
        rows.append(
            {
                "featureId": gene,
                "indicator": x,
                "coefficient": b,
                "contribution": b * x if x else 0.0,
            }
        )
    reconstructed = fsum([model["intercept"], *(r["contribution"] for r in rows)])
    if reconstructed != logit or expit(reconstructed) != expit(logit):
        raise ValueError("Decomposition failed frozen score check")
    ranked = sorted(rows, key=lambda r: (-abs(r["contribution"]), r["featureId"]))
    active = {r["featureId"]: r["contribution"] for r in ranked if r["contribution"]}
    warnings.append({"code": "RESEARCH_ONLY", "message": NOTICE})
    if (DATA / "manifest.json").exists():
        annotations = summarize(active, load())
    else:
        annotations = None
        warnings.append(
            {
                "code": "ANNOTATIONS_UNAVAILABLE",
                "message": "Run python -m ml.pathways.cli download",
            }
        )
    return {
        "researchOnly": True,
        "featureSchemaVersion": model["featureSchemaVersion"],
        "featureDefinition": model["preprocessing"],
        "genes": rows,
        "positive": [g for g, v in active.items() if v > 0],
        "negative": [g for g, v in active.items() if v < 0],
        "predictedClass": "Basal" if expit(logit) >= model["threshold"] else "Other",
        "reconstructedLogOdds": reconstructed,
        "reconstructedProbability": float(expit(reconstructed)),
        "annotations": annotations,
    }
