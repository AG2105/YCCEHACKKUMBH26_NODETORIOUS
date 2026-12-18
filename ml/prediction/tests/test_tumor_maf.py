import json
import subprocess
import sys
from dataclasses import asdict, replace

import pytest
from scipy.special import expit

from ml.pathways.references import Reference
from ml.prediction import competition_model as model
from ml.prediction import maf_inference as live
from ml.prediction import tumor_maf as workflow
from ml.prediction.tests.test_maf_inference import call, write


@pytest.fixture
def setup(tmp_path, monkeypatch):
    fasta = tmp_path / "reference.fa"
    fasta.write_text(">1\nACGATGTCAGT\n", encoding="ascii")
    monkeypatch.setitem(workflow.sbs96.BUILDS, "GRCh37", 11)
    ref = Reference(
        {"TP53", "ALK", "BRCA1"},
        {"R-HSA-1": ("test", {"TP53", "ALK"}), "R-HSA-2": ("other", {"BRCA1"})},
        [],
        [],
    )
    monkeypatch.setattr(workflow, "_pathway_reference", lambda: ref)
    meta = workflow.TumorMetadata(
        "unseen-A",
        "synthetic GRCh37 test",
        "synthetic calls",
        True,
        "WGS",
        True,
        "synthetic annotation",
    )
    options = workflow.AnalysisOptions(fasta=fasta, fasta_assembly="GRCh37")
    return meta, options


def variant(**changes):
    return (
        call(
            Chromosome="1",
            Start_Position="2",
            End_Position="2",
            Reference_Allele="C",
            Tumor_Seq_Allele2="T",
        )
        | changes
    )


def test_count_ground_truth_and_method_isolation(tmp_path, setup):
    meta, options = setup
    deletion = variant(Tumor_Seq_Allele2="-", Variant_Classification="Frame_Shift_Del")
    insertion = variant(
        Start_Position="4",
        End_Position="5",
        Reference_Allele="-",
        Tumor_Seq_Allele2="A",
        Variant_Classification="Frame_Shift_Ins",
    )
    maf = write(tmp_path / "known.maf", variant(), deletion, insertion)
    result = workflow.analyze_tumor_maf(maf, "GRCh37", meta, options)
    assert result.accepted_alleles == 3
    assert result.sbs96_spectrum.data["counts"]["A[C>T]G"] == 1
    assert len(result.sbs96_spectrum.data["counts"]) == 96
    assert result.id83_spectrum.data["counts"]["1:Del:C:0"] == 1
    assert result.id83_spectrum.data["counts"]["1:Ins:T:1"] == 1
    assert len(result.id83_spectrum.data["counts"]) == 83
    assert result.sbs96_activities.status == "conditional"
    assert result.id83_activities.reasons == ("pinned_grch37_id_reference_required",)
    assert result.reactome_enrichment.data["mappedGenes"] == ["TP53"]
    assert result.string_influence.status == "disabled"
    assert result.prediction.status == "prediction_unavailable"
    assert "unsupported_or_unknown_specimen" in result.prediction.reasons
    assert "coverage_evidence_required" in result.prediction.reasons


def test_panel_spectrum_and_assay_background(tmp_path, setup):
    meta, options = setup
    maf = write(tmp_path / "panel.maf", variant())
    panel = replace(
        meta,
        sequencing_type="PANEL",
        tumor_origin="breast",
        specimen_type="primary",
        assay=live.model.ASSAY,
    )
    no_background = workflow.analyze_tumor_maf(maf, "37", panel, options)
    assert no_background.reactome_enrichment.reasons == (
        "assay_gene_universe_required",
    )
    assert no_background.sbs96_spectrum.data["accepted"] == 1
    assert no_background.sbs96_activities.data is None
    assert no_background.prediction.reasons == ("coverage_evidence_required",)
    supplied = workflow.analyze_tumor_maf(
        maf, "37", panel, replace(options, pathway_universe=("TP53", "BRCA1"))
    )
    assert supplied.reactome_enrichment.data["backgroundMode"] == "explicit"


def test_grch38_id83_catalogues_without_falling_back_to_grch37(tmp_path, setup, monkeypatch):
    meta, options = setup
    monkeypatch.setitem(workflow.sbs96.BUILDS, "GRCh38", 11)
    ref37 = tmp_path / "COSMIC_v3.6_ID_GRCh37.txt"
    ref37.write_text("must never be read for GRCh38", encoding="ascii")
    maf = write(tmp_path / "grch38.maf", variant(NCBI_Build="GRCh38", Tumor_Seq_Allele2="-", Variant_Classification="Frame_Shift_Del"))
    result = workflow.analyze_tumor_maf(maf, "GRCh38", meta, replace(options,fasta_assembly="GRCh38",id_reference=ref37,bootstrap_signatures=True))
    assert result.id83_spectrum.data["counts"]["1:Del:C:0"] == 1
    assert result.id83_activities.status == "unavailable"
    assert result.id83_activities.reasons == ("verified_grch38_id83_reference_unavailable",)
    assert result.id83_activities.data is None


def test_missing_annotation_and_rejected_rows(tmp_path, setup):
    meta, options = setup
    maf = write(
        tmp_path / "mixed-quality.maf",
        variant(Hugo_Symbol=""),
        variant(Start_Position="5", End_Position="5", Reference_Allele="G"),
    )
    result = workflow.analyze_tumor_maf(maf, "37", meta, options)
    assert result.sbs96_spectrum.data["accepted"] == 1
    assert [r.reason for r in result.rejected_calls] == ["reference allele mismatch"]
    assert result.reactome_enrichment.reasons == ("no_eligible_approved_genes",)
    assert result.reactome_enrichment.data["unresolved"] == {"<missing gene>": 1}


def test_conflicting_duplicate_gene_annotations_are_excluded(tmp_path, setup):
    meta, options = setup
    maf = write(tmp_path / "duplicate.maf", variant(), variant(Hugo_Symbol="ALK"))
    result = workflow.analyze_tumor_maf(maf, "37", meta, options)
    assert result.sbs96_spectrum.data["accepted"] == 1
    assert result.reactome_enrichment.data["unresolved"] == {
        "conflicting_duplicate_annotations": 1
    }


def test_empty_report_and_missing_fasta(tmp_path, setup):
    meta, options = setup
    result = workflow.analyze_tumor_maf(
        write(tmp_path / "empty.maf"), "37", meta, options
    )
    assert result.input_rows == 0
    assert result.sbs96_activities.reasons == ("empty_spectrum",)
    assert result.id83_activities.reasons == ("empty_spectrum",)
    result = workflow.analyze_tumor_maf(
        write(tmp_path / "unreferenced.maf", variant()), "37", meta
    )
    assert result.sbs96_spectrum.reasons == ("reference_fasta_required",)
    assert result.reactome_enrichment.status == "ok"


@pytest.mark.parametrize(
    ("rows", "code"),
    [
        ([variant(NCBI_Build="GRCh38")], "assembly_conflict"),
        ([variant(Tumor_Sample_Barcode="other"), variant()], "mixed_samples"),
        ([variant(Mutation_Status="Germline")], "somatic_conflict"),
    ],
)
def test_global_input_conflicts(tmp_path, setup, rows, code):
    meta, options = setup
    path = write(tmp_path / "conflict.maf", *rows)
    with pytest.raises(workflow.InputIncompatibility) as exc:
        workflow.analyze_tumor_maf(path, "37", meta, options)
    assert exc.value.code == code


def test_normal_entry_point_and_exact_frozen_tree_explanation(tmp_path):
    artifact = model.load(model.ARTIFACT, expected_sha256=live.SHA256)
    meta = workflow.TumorMetadata(
        "unseen-A",
        "synthetic GRCh37",
        "synthetic panel test",
        True,
        "PANEL",
        True,
        "synthetic HGNC",
        "breast",
        "primary",
        model.ASSAY,
        tuple(artifact["featureSpec"]["genes"]),
    )
    path = write(tmp_path / "valid.maf", call())
    result = workflow.analyze_tumor_maf(path, "GRCh37", meta)
    assert result.prediction.status == "conditional"
    prediction = result.prediction.data
    assert artifact["model"]["kind"] == "tree"
    assert (
        len(artifact["model"]["trees"])
        == len(prediction["explanation"]["stumps"])
        == 45
    )
    independent = model.predict(["TP53"], assay=model.ASSAY, artifact=artifact)
    assert (
        float(expit(prediction["explanation"]["calibrated_logit"]))
        == independent["basalProbability"]
    )
    assert prediction["basal_probability"] == independent["basalProbability"]


def test_missing_reference_preserves_pathway_result(tmp_path, setup):
    meta, options = setup
    path = write(tmp_path / "input.maf", variant())
    result = workflow.analyze_tumor_maf(
        path, "37", meta, replace(options, fasta=tmp_path / "missing.fa")
    )
    assert result.sbs96_spectrum.reasons[0] == "reference_fasta_unavailable"
    assert result.id83_spectrum.status == "unavailable"
    assert result.reactome_enrichment.status == "ok"


def test_cli_preserves_stage_outcomes(tmp_path, setup):
    meta, _ = setup
    sidecar = tmp_path / "metadata.json"
    sidecar.write_text(
        json.dumps(asdict(replace(meta, annotation_source=None))), encoding="utf8"
    )
    command = [
        sys.executable,
        "-B",
        "-m",
        "ml.prediction.tumor_maf",
        str(write(tmp_path / "sample.maf", variant())),
        "--metadata",
        str(sidecar),
    ]
    result = subprocess.run(
        [*command, "--assembly", "37"], capture_output=True, text=True, check=True
    )
    payload = json.loads(result.stdout)
    assert payload["sample_id"] == "unseen-A"
    assert payload["prediction"]["status"] == "prediction_unavailable"
    refused = subprocess.run(
        [*command, "--assembly", "38"], capture_output=True, text=True, check=False
    )
    assert refused.returncode == 2
    assert json.loads(refused.stdout)["code"] == "assembly_conflict"
