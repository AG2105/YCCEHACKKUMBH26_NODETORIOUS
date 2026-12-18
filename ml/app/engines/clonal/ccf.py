"""Copy-number adjusted CCF under an explicit clonal copy-number model."""
import math

from app.core.exceptions import ResourceUnavailable
from app.schemas.mutation import Mutation


def local_copy_number(item, segments):
    """Resolve a measured local CN and reject conflicting covering measurements."""
    matches = [
        segment for segment in segments
        if segment["sampleId"] == item["sampleId"]
        and segment["chromosome"].removeprefix("chr") == item["chromosome"].removeprefix("chr")
        and segment["genomeBuild"] == item["genomeBuild"]
        and segment["startPosition"] <= item["position"] <= item["endPosition"] <= segment["endPosition"]
    ]
    cn = item["totalCopyNumber"]
    if len(matches) > 1 or cn is None and not matches:
        raise ResourceUnavailable("Require one unambiguous local copy-number measurement")
    if not matches:
        return cn
    segment_cn = matches[0]["totalCopyNumber"]
    if cn is not None and not math.isclose(cn, segment_cn, abs_tol=1e-6):
        raise ValueError("Mutation and segment copy numbers conflict")
    return segment_cn


def estimate(row: Mutation, *, normal_copy_number: float | None = None) -> float:
    """Compute VAF*(purity*tumour_CN+(1-purity)*normal_CN)/(purity*m).

    Multiplicity and purity are required. The default normal CN applies only
    to autosomes. Reject impossible values instead of silently clipping.
    """
    vaf, purity, cn, mult = (
        row.variant_allele_frequency, row.tumor_purity,
        row.total_copy_number, row.mutation_multiplicity,
    )
    if any(value is None for value in (vaf, purity, cn, mult)):
        raise ValueError("CCF requires VAF, purity, total copy number and multiplicity")
    chromosome = row.chromosome.removeprefix("chr")
    if chromosome not in {str(i) for i in range(1, 23)} | {"X", "Y"}:
        raise ValueError("Unsupported chromosome")
    if normal_copy_number is None:
        if chromosome in {"X", "Y"}:
            raise ValueError("Explicit normal sex-chromosome copy number required")
        normal_copy_number = 2.0
    if not math.isfinite(normal_copy_number) or normal_copy_number < 0:
        raise ValueError("Invalid normal copy number")
    if cn <= 0 or mult > cn:
        raise ValueError("Incompatible multiplicity and total copy number")
    ccf = vaf * (purity * cn + (1 - purity) * normal_copy_number) / (purity * mult)
    if not 0 <= ccf <= 1:
        raise ValueError("CCF outside [0,1]; review purity, copy number and multiplicity")
    return ccf
