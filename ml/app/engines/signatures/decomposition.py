import pandas as pd

from app.schemas.signature import SignatureResult


def fit(counts: dict[str, int], reference: pd.DataFrame) -> SignatureResult:
    """TODO Fit via SigProfilerAssignment and NNLS. Report normalized exposures,
    residuals and bootstrap uncertainty."""
    raise NotImplementedError("fit")


def discover(training: pd.DataFrame, rank: int, seed: int) -> pd.DataFrame:
    """TODO Fit seeded scikit-learn NMF on training catalogues only."""
    raise NotImplementedError("discover")
