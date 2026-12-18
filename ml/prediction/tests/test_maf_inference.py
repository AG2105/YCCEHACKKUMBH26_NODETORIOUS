import csv
import gzip
import json
import math
import subprocess
import sys
from dataclasses import asdict, replace

import numpy as np
import pytest

from ml.prediction import competition_model as model
from ml.prediction import maf_inference as live


@pytest.fixture(scope="module")
def artifact():
    return live._resources()[0]


@pytest.fixture
def evidence(artifact):
    return live.SampleEvidence(
        "unseen-A",
        model.ASSAY,
        live.BUILD,
        "breast",
        "primary",
        True,
        True,
        artifact["featureSpec"]["genes"],
        "synthetic calls",
        "synthetic test provenance",
    )


def call(**changes):
    return {
        "Tumor_Sample_Barcode": "unseen-A",
        "NCBI_Build": live.BUILD,
        "Hugo_Symbol": "TP53",
        "Chromosome": "chr17",
        "Start_Position": "7579472",
        "End_Position": "7579472",
        "Reference_Allele": "G",
        "Tumor_Seq_Allele2": "C",
        "Variant_Classification": "Missense_Mutation",
        **changes,
    }


def write(path, *rows):
    fields = sorted(live.REQUIRED | set().union(*rows))
    with (gzip.open if path.suffix == ".gz" else open)(
        path, "wt", newline="", encoding="utf8"
    ) as file:
        file.write("# test fixture\n")
        writer = csv.DictWriter(file, fieldnames=fields, delimiter="\t")
        writer.writeheader()
        writer.writerows(rows)
    return path


def test_unseen_feature_math_and_stump_explanation(tmp_path, evidence, artifact):
    path = write(tmp_path / "a.maf.gz", call())
    result = live.infer_maf(path, evidence=evidence)
    assert result.status == "scored"
    assert result.applicability == "conditional_research"
    assert result.diagnostics.qualifying_calls == 1
    features = dict(zip(result.feature_order, result.features, strict=True))
    assert sum(features[f"gene:{g}"] for g in evidence.callable_genes) == 1
    assert features["gene:TP53"] == 1
    for pathway, members in artifact["featureSpec"]["pathways"].items():
        expected = -math.log10(len(members) / 168) if "TP53" in members else 0
        assert features[f"ora:{pathway}"] == pytest.approx(expected, abs=1e-12)
    legacy = model.predict(["TP53"], assay=model.ASSAY, artifact=artifact)
    assert legacy["basalProbability"] == result.basal_probability
    explanation = result.explanation
    assert len(explanation.stumps) == 45
    assert {s.source for s in explanation.stumps} == {
        "observed_gene_indicator",
        "derived_reactome_ora",
    }
    value = explanation.intercept
    for stump in explanation.stumps:
        value += stump.logit_increment
    assert value + explanation.calibration_offset == explanation.calibrated_logit
    assert explanation.counterfactual_status == "unsupported"


def test_permutation_alias_duplicates_and_patient_isolation(tmp_path, evidence):
    a = call()
    b = call(
        Hugo_Symbol="ALK",
        Chromosome="2",
        Start_Position="29443695",
        End_Position="29443695",
    )
    first = live.infer_maf(write(tmp_path / "first.maf", a, b), evidence=evidence)
    alias = {**a, "Hugo_Symbol": "p53", "Chromosome": "17"}
    second = live.infer_maf(
        write(tmp_path / "second.maf", b, alias, a), evidence=evidence
    )
    assert first.features == second.features
    assert first.basal_probability == second.basal_probability
    assert second.diagnostics.duplicate_calls == 1
    assert second.diagnostics.aliases == (("p53", "TP53"),)
    assert first == live.infer_maf(tmp_path / "first.maf", evidence=evidence)
    empty = live.infer_maf(
        write(tmp_path / "empty.maf"), evidence=replace(evidence, sample_id="unseen-B")
    )
    assert not any(empty.features)
    assert not empty.diagnostics.mutated_genes
    assert "no_qualifying_reported_mutations" in empty.diagnostics.warnings


def test_sample_selection_and_nonqualifying_calls(tmp_path, evidence):
    path = write(
        tmp_path / "multi.maf",
        call(),
        call(
            Tumor_Sample_Barcode="unseen-B",
            Variant_Classification="Silent",
            Hugo_Symbol="Unknown",
        ),
    )
    with pytest.raises(live.Incompatibility, match="explicitly") as exc:
        live.infer_maf(path, evidence=evidence)
    assert exc.value.code == "ambiguous_sample"
    a = live.infer_maf(path, evidence=evidence, sample_id="unseen-A")
    assert a.diagnostics.selected_rows == 1
    b = live.infer_maf(
        path, evidence=replace(evidence, sample_id="unseen-B"), sample_id="unseen-B"
    )
    assert b.diagnostics.filtered_calls == 1
    assert b.diagnostics.unresolved_annotations == ("Unknown",)
    assert not any(b.features)
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(path, evidence=evidence, sample_id="unseen-B")
    assert exc.value.code == "sample_mismatch"
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(
            path, evidence=replace(evidence, sample_id="unseen-C"), sample_id="unseen-C"
        )
    assert exc.value.code == "sample_not_found"


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"NCBI_Build": "GRCh38"}, "unsupported_build"),
        ({"NCBI_Build": ""}, "unsupported_build"),
        ({"Chromosome": "0"}, "invalid_variant"),
        ({"End_Position": "999999999"}, "invalid_variant"),
        ({"Reference_Allele": "N"}, "invalid_variant"),
        ({"Tumor_Seq_Allele2": "G"}, "invalid_variant"),
        ({"Tumor_Seq_Allele2": "C,A"}, "invalid_variant"),
        ({"Variant_Classification": "typo"}, "invalid_classification"),
        ({"Hugo_Symbol": "unknown"}, "unmapped_gene"),
        ({"Hugo_Symbol": "ALK1"}, "ambiguous_gene"),
        ({"Hugo_Symbol": "BRCA2", "Sequencing_Type": "WGS"}, "unsupported_assay"),
        ({"Hugo_Symbol": "TTN"}, "off_panel_gene"),
        ({"Mutation_Status": "Germline"}, "conflicting_somatic_status"),
    ],
)
def test_variant_refusal(tmp_path, evidence, changes, code):
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(write(tmp_path / "bad.maf", call(**changes)), evidence=evidence)
    assert exc.value.payload()["code"] == code
    assert "basal_probability" not in exc.value.payload()


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"assay": "WGS"}, "unsupported_assay"),
        ({"assay": "different-panel"}, "unsupported_assay"),
        ({"build": "GRCh38"}, "unsupported_build"),
        ({"tumor_origin": "lung"}, "unsupported_specimen"),
        ({"specimen_type": "metastatic"}, "unsupported_specimen"),
        ({"report_complete": False}, "incomplete_evidence"),
        ({"somatic_only": False}, "incomplete_evidence"),
        ({"callable_genes": ("TP53",)}, "incomplete_coverage"),
        ({"provenance": ""}, "metadata_required"),
    ],
)
def test_evidence_refusal(tmp_path, evidence, changes, code):
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(
            write(tmp_path / "test.maf"), evidence=replace(evidence, **changes)
        )
    assert exc.value.code == code


def test_conflicting_duplicate_and_reference_check(tmp_path, evidence):
    path = write(tmp_path / "reference.maf", call())
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(path, evidence=evidence, reference_bases=lambda *_: "A")
    assert exc.value.code == "reference_mismatch"
    checked = live.infer_maf(path, evidence=evidence, reference_bases=lambda *_: "G")
    assert "reference_bases_attested_only" not in checked.diagnostics.warnings
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(
            write(path, call(), call(Variant_Classification="Silent")),
            evidence=evidence,
        )
    assert exc.value.code == "conflicting_annotations"


def test_multi_variant_gene_and_indels(tmp_path, evidence):
    path = write(
        tmp_path / "indels.maf",
        call(
            Reference_Allele="-",
            Tumor_Seq_Allele2="AT",
            End_Position="7579473",
            Variant_Classification="Frame_Shift_Ins",
        ),
        call(
            Reference_Allele="GC",
            Tumor_Seq_Allele2="-",
            End_Position="7579473",
            Variant_Classification="Frame_Shift_Del",
        ),
    )
    result = live.infer_maf(path, evidence=evidence)
    assert result.diagnostics.mutated_genes == ("TP53",)
    assert result.diagnostics.qualifying_calls == 2
    assert result.features[result.feature_order.index("gene:TP53")] == 1


def test_checksum_and_feature_validation(tmp_path, artifact):
    path = tmp_path / "bad.json"
    path.write_bytes(model.ARTIFACT.read_bytes() + b" ")
    with pytest.raises(ValueError, match="checksum"):
        model.load(path, expected_sha256=live.SHA256)
    with pytest.raises(ValueError, match="footprint"):
        live._build_features(["TTN"], artifact)
    assert np.signbit(live._build_features([], artifact)[0, -1])


def test_malformed_table_and_unannotated_vcf(tmp_path, evidence):
    path = tmp_path / "bad.maf"
    path.write_text("Chromosome\tStart_Position\n", encoding="utf8")
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(path, evidence=evidence)
    assert exc.value.code == "invalid_header"
    write(path)
    with path.open("a", encoding="utf8") as file:
        file.write("short\n")
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(path, evidence=evidence)
    assert exc.value.code == "invalid_row"
    with pytest.raises(live.Incompatibility) as exc:
        live.infer_maf(tmp_path / "calls.vcf", evidence=evidence)
    assert exc.value.code == "unsupported_format"


def test_cli_end_to_end(tmp_path, evidence):
    path = write(tmp_path / "file.maf", call())
    sidecar = tmp_path / "metadata.json"
    sidecar.write_text(json.dumps(asdict(evidence)), encoding="utf8")
    command = [
        sys.executable,
        "-B",
        "-m",
        "ml.prediction.maf_inference",
        str(path),
        "--metadata",
        str(sidecar),
    ]
    completed = subprocess.run(command, capture_output=True, text=True, check=True)
    assert json.loads(completed.stdout)["diagnostics"]["mutated_genes"] == ["TP53"]
    assert json.loads(completed.stdout)["status"] == "scored"
    bad = subprocess.run(
        [*command, "--sample-id", "unseen-C"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert bad.returncode == 2
    assert json.loads(bad.stdout)["code"] == "sample_mismatch"
