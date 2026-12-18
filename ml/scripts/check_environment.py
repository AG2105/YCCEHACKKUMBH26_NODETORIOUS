import sys
from importlib.metadata import PackageNotFoundError, version

if __name__ == "__main__":
    print(sys.version)
    valid = sys.version_info[:2] == (3, 11)
    for name in ("fastapi", "uvicorn", "pydantic", "pydantic-settings", "numpy",
                 "pandas", "scipy", "scikit-learn", "networkx", "pytest", "jsonschema", "referencing"):
        try:
            print(name, version(name))
        except PackageNotFoundError:
            print(name, "missing")
            valid = False
    sys.exit(0 if valid else 1)
