from app.schemas.common import Contract


class PathwayResult(Contract):
    gene_scores: dict[str, float]
    pathway_scores: dict[str, float]
    unmapped_genes: list[str]
