from app.schemas.common import Contract, Fraction
from app.schemas.pathway import PathwayResult
from app.schemas.signature import SignatureResult


class Features(Contract):
    signatures: SignatureResult
    pathways: PathwayResult


class Prediction(Contract):
    model_version: str
    probabilities: dict[str, Fraction]
