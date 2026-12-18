from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NAME = "OncoTrace AI"
VERSION = "0.1.0"
ENGINES = ("preprocessing", "signatures", "pathways", "prediction",
           "clonal", "resistance", "evidence")
REFERENCES = ("cosmic", "genome", "string", "reactome", "civic")
