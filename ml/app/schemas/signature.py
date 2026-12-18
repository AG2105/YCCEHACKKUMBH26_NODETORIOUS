from app.schemas.common import Contract, Fraction


class SignatureResult(Contract):
    reference_version: str
    exposures: dict[str, Fraction]
    reconstruction_error: float
    uncertainty: dict[str, tuple[Fraction, Fraction]] | None
    warnings: list[str]
