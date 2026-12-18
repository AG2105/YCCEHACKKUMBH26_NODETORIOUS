from pydantic import BaseModel


def as_json(model: BaseModel) -> str:
    """Serialize a validated contract without fallback coercion."""
    return model.model_dump_json(exclude_none=False)
