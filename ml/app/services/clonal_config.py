from typing import Any

from app.core.exceptions import InputTypeError


def clonality_config(sample: dict[str, Any]) -> dict[str, Any]:
    metadata = sample.get("metadata")
    if not isinstance(metadata, dict):
        raise InputTypeError("Sample metadata must be an object")
    config = metadata.get("clonality", {})
    if not isinstance(config, dict):
        raise InputTypeError("Clonality configuration must be an object")
    for key in ("mutationMultiplicities", "copyNumberStates",
                "normalCopyNumbers", "normalCopyNumbersByMutation"):
        mapping_setting(config, key)
    for key in ("advanced", "inferMultiplicity"):
        if key in config and not isinstance(config[key], bool):
            raise InputTypeError(f"Clonality setting {key} must be a boolean")
    focus = config.get("focusSampleId")
    if focus is not None and (not isinstance(focus, str) or not focus):
        raise InputTypeError("Clonality focusSampleId must be a nonempty string")
    return config


def mapping_setting(config: dict[str, Any], key: str) -> dict[str, Any]:
    value = config.get(key, {})
    if not isinstance(value, dict):
        raise InputTypeError(f"Clonality setting {key} must be an object")
    return value
