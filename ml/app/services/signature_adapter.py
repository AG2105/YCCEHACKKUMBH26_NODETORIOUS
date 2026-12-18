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
    default = Path(__file__).resolve().parents[2] / "data/reference/genome" / ("hg38.fa" if build == "GRCh38" else "hg19.fa")
    value = os.environ.get(f"REFERENCE_FASTA_{build.upper()}", str(default))
    if not value or not Path(value).is_file() or not Path(value + ".fai").is_file():
        raise ResourceUnavailable("Matching indexed FASTA required")
    with Fasta(value, as_raw=True, rebuild=False) as genome:
        key=next((k for k in ("1","chr1") if k in genome),None)
        if key is None or len(genome[key])!=BUILDS[build]:
            raise ResourceUnavailable("FASTA assembly incompatible")
    return Path(value)


def capabilities():
    from ml.prediction.inference import load_model

    builds = []
    for build in ("GRCh37", "GRCh38"):
        try:
            reference(build)
            load(build)
            builds.append(build)
        except (OSError, ValueError, ResourceUnavailable):
            continue
    try:
        load_model()
        prediction_available = True
    except (OSError, ValueError):
        prediction_available = False
    return {"signatures": bool(builds), "referenceBuilds": builds,
            "indelSignatures": False, "pathways": True,
            "prediction": prediction_available, "explainability": prediction_available,
            "counterfactuals": prediction_available}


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
    method = os.environ.get("SBS_FIT_METHOD", "nnls")
    if method not in {"nnls", "forward"}:
        raise ResourceUnavailable("Unsupported SBS_FIT_METHOD")
    result = fit(counts, load(build), select=method == "forward")
    result = signature_result(result, request["analysisId"])
    if audit["nonSBSCount"]:
        from app.engines.signatures.indel import catalogue
        from app.schemas.mutation import Mutation

        indels = [Mutation(sample_id="single", chromosome=r["chrom"], position=r["pos"],
                           end_position=r["pos"]+len(r["ref"])-1, reference_allele=r["ref"],
                           alternate_allele=r["alt"], genome_build=build)
                  for r in audit["nonSBS"] if len(r["ref"]) != len(r["alt"])
                  and "-" not in (r["ref"], r["alt"])]
        if indels:
            channels = catalogue(indels, path)
            result["indelSpectrum"] = [{"channelId": k, "count": v} for k, v in channels.items()]
            result["warnings"] = [w for w in result["warnings"] if w["code"] != "SBS_ONLY"]
            result["warnings"].append({"code": "ID83_COUNTS",
                "message": "ID83 counts only. Exposures describe SBS96. Uncertainty unavailable."})
        if len(indels) != audit["nonSBSCount"]:
            result["warnings"].append({"code": "NON_SBS_EXCLUDED",
                "message": "Excluded unanchored alleles or multi-base substitutions."})
    validate("SignatureResult", result)
    return result
