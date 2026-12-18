from pathlib import Path

from sklearn.linear_model import LogisticRegression

from app.schemas.prediction import Prediction


def load(path: Path, digest: str) -> LogisticRegression:
    """TODO Verify trusted checkpoint hash and feature schema before loading."""
    raise NotImplementedError("load")


def predict(model: LogisticRegression, features: list[float]) -> Prediction:
    """TODO Map predict_proba to versioned subtype labels."""
    raise NotImplementedError("predict")
