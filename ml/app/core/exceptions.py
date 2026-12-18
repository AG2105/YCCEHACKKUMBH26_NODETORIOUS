class EnginePending(NotImplementedError):
    """The requested computation has no implementation yet."""


class ResourceUnavailable(RuntimeError):
    """A required, validated resource is missing."""


class InputTypeError(TypeError, ValueError):
    """Invalid research parameter type, compatible with existing ValueError consumers."""
