"""Canonical SBS96 adapter around Anuj's hash-verified COSMIC NNLS engine."""
import os
from pathlib import Path

from pyfaidx import Fasta

from app.core.exceptions import ResourceUnavailable
from app.services.contract_validation import validate
from ml.signatures.cosmic_loader import load
from ml.signatures.decomposition import fit
from ml.signatures.sbs96 import BUILDS
from ml.signatures.sbs96 import profile as spectrum
from ml.signatures.schemas import signature_result


def reference(build):
    value = os.environ.get(f"REFERENCE_FASTA_{build.upper()}")
    if not value or not Path(value).is_file() or not Path(value + ".fai").is_file():
        raise ResourceUnavailable("Matching indexed FASTA required")
    with Fasta(value, as_raw=True, rebuild=False) as genome:
        key=next((k for k in ("1","chr1") if k in genome),None)
        if key is None or len(genome[key])!=BUILDS[build]:
            raise ResourceUnavailable("FASTA assembly incompatible")
    return Path(value)


def capabilities():
    builds = []
    for build in ("GRCh37", "GRCh38"):
        try:
            reference(build)
            load(build)
            builds.append(build)
        except (OSError, ValueError, ResourceUnavailable):
            continue
    return {"signatures": bool(builds), "referenceBuilds": builds,
            "indelSignatures": False, "pathways": True,
            "prediction": False, "explainability": False}


def analyze(request):
    validate("ProfileAnalysisRequest", request)
    profile = request["profile"]
    if len(profile["mutations"]) > 50000 or len(profile["sampleMetadata"]) != 1:
        raise ValueError("Require one sample and <=50000 mutations")
    if profile["sampleMetadata"][0]["sequencingType"] != "WGS":
        raise ValueError("Genome signature reference supports explicitly declared WGS only")
    build = profile["sampleMetadata"][0]["genomeBuild"]
    path = reference(build)
    rows = [{"chrom": m["chromosome"], "pos": m["position"],
             "ref": m["referenceAllele"], "alt": m["alternateAllele"],
             "mutationId": m["mutationId"]} for m in profile["mutations"]]
    if any(m["filters"] and m["filters"] != ["PASS"] for m in profile["mutations"]):
        raise ValueError("Resolve filtered records before analysis")
    counts, audit = spectrum(rows, path, build)
    if audit["rejectedCount"]:
        raise ValueError("Reference incompatible or unresolved records")
    if not audit["acceptedCount"]:
        raise ValueError("No supported SNVs")
    result = fit(counts, load(build))
    result = signature_result(result, request["analysisId"])
    if audit["nonSBSCount"]:
        result["warnings"].append({"code": "NON_SBS_EXCLUDED", "message": "Indel signature analysis unavailable; non-SBS records excluded"})
    validate("SignatureResult", result)
    return result
