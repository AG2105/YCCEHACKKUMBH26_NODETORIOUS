"""Conservative single-sample reconstruction without invented parent edges."""
import numpy as np

from app.schemas.clone import Clone, CloneTree


def reconstruct(labels: list[int], fractions: list[float]) -> CloneTree:
    """CCF clusters do not identify a phylogeny from one bulk sample.

    A cluster is a trunk candidate only when its mean CCF is at least 0.95.
    This is a declared heuristic, not a posterior probability.
    """
    if len(labels) != len(fractions) or not labels:
        raise ValueError("Aligned nonempty labels and CCF required")
    values = np.asarray(fractions, dtype=float)
    if not np.isfinite(values).all() or (values < 0).any() or (values > 1).any():
        raise ValueError("Invalid CCF")
    groups = sorted(set(labels), key=lambda k: -np.mean(values[np.array(labels) == k]))
    clones = []
    for index, label in enumerate(groups):
        indices = [i for i, value in enumerate(labels) if value == label]
        prevalence = float(values[indices].mean())
        role = "trunk" if index == 0 and prevalence >= 0.95 else "ambiguous"
        clones.append(Clone(
            clone_id=f"clone-{index + 1}", parent_id=None, role=role,
            fraction=prevalence, mutation_indices=indices, confidence=None,
        ))
    return CloneTree(clones=clones, ambiguities=[
        "Single-sample CCF ordering does not establish ancestry",
        "Clone fractions are overlapping cellular prevalences, not exclusive populations",
        "GMM fitting uses CCF point estimates; read-count assignment stability is evaluated separately",
    ])
