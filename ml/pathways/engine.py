"""One-sided, competitive over-representation analysis on distinct genes."""

import hashlib
from collections import Counter

from scipy.stats import false_discovery_control, hypergeom

from .references import Reference


def validate(values, approved, field):
    if not isinstance(values, list) or not values:
        raise ValueError(f"{field} must be a nonempty array")
    if any(not isinstance(s, str) or not s or s.strip() != s for s in values):
        raise ValueError(f"{field} requires exact nonblank HGNC symbol strings")
    counts = Counter(values)
    invalid = sorted(counts.keys() - approved)
    if invalid:
        raise ValueError(f"Unapproved HGNC symbols in {field}: {invalid}")
    return set(counts), sorted(s for s, count in counts.items() if count > 1)


def analyze(genes, reference: Reference, universe=None):
    query, duplicates = validate(genes, reference.approved, "genes")
    annotated = set().union(*(members for _, members in reference.pathways.values()))
    background = annotated
    background_duplicates = []
    if universe is not None:
        background, background_duplicates = validate(
            universe, reference.approved, "universe"
        )
        if query - background:
            raise ValueError(
                f"Query outside supplied universe: {sorted(query - background)}"
            )
    mapped = query & annotated
    if not mapped:
        raise ValueError(f"No query genes mapped to Reactome: {sorted(query)}")
    # The default conditions on annotation. Explicit universes retain eligible nonmembers.
    tested = query & background
    N, n = len(background), len(tested)
    if not 0 < n < N:
        raise ValueError("Tested query must be a nonempty proper subset of background")
    rows = []
    for identifier, (name, members) in sorted(reference.pathways.items()):
        eligible = members & background
        if not 0 < len(eligible) < N:
            continue
        hits = sorted(eligible & tested)
        rows.append(
            {
                "pathwayId": identifier,
                "name": name,
                "pathwaySize": len(eligible),
                "overlap": len(hits),
                "affectedGenes": hits,
            }
        )
    if not rows:
        raise ValueError("No testable pathways in this universe")
    p = hypergeom.sf(
        [r["overlap"] - 1 for r in rows], N, [r["pathwaySize"] for r in rows], n
    )
    q = false_discovery_control(p, method="bh")
    for row, raw, adjusted in zip(rows, p, q, strict=True):
        row.update(pValue=float(raw), qValue=float(adjusted))
    rows.sort(key=lambda r: (r["qValue"], r["pValue"], r["pathwayId"]))
    return {
        "method": "hypergeom.sf + BH",
        "sources": reference.sources,
        "backgroundMode": "explicit" if universe is not None else "Reactome annotated",
        "backgroundSize": N,
        "backgroundSHA256": hashlib.sha256(
            "\n".join(sorted(background)).encode()
        ).hexdigest(),
        "querySize": n,
        "mappedGenes": sorted(mapped),
        "unmappedGenes": sorted(query - annotated),
        "duplicateGenes": duplicates,
        "duplicateBackgroundGenes": background_duplicates,
        "unannotatedBackgroundGenes": sorted(background - annotated),
        "excludedReferenceSymbols": reference.excluded,
        "testedPathways": len(rows),
        "pathways": rows,
    }
