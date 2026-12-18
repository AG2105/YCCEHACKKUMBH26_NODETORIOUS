"""Load the repository's canonical schemas and semantic validator lazily."""
from functools import lru_cache
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import ModuleType
from typing import Any


@lru_cache
def helper() -> ModuleType:
    path = Path(__file__).resolve().parents[3] / "contracts" / "python" / "validate.py"
    spec = spec_from_file_location("canonical_validator", path)
    module = module_from_spec(spec)
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), module.__dict__)
    return module


def validate(name: str, payload: dict[str, Any]) -> None:
    from app.services.clonal_analysis import finite_payload

    if not finite_payload(payload) or helper().validate_contract(name, payload):
        raise ValueError("Payload does not satisfy canonical contract")
