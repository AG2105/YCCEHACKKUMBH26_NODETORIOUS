# MED-03 Phase 3 live MAF compatibility

**Decision: CONDITIONAL.** The frozen research classifier can score an unseen annotated GRCh37 MAF when the caller supplies sample-specific evidence for a complete METABRIC_173 somatic report from a primary breast tumor. The workflow accepts arbitrary sample barcodes. The historical replay establishes equivalence with the reconstructed Phase 3 pipeline and the saved probabilities. The original per-patient Phase 3 feature matrix is unavailable, and external same-assay biological applicability remains unvalidated.

## Training lineage and feasibility

The pinned cBioPortal MAF supplies the reported class and Hugo symbol for each event. Training accepts exactly the nine classes in the artifact's `variantClasses`. It keeps approved literal symbols in the METABRIC panel after the five fixed cross-release exclusions. Per specimen and per gene, any eligible call sets the indicator to 1. Duplicate records and additional calls in the same gene leave this binary indicator unchanged. The historical sequencing case list and panel matrix establish sample-level report eligibility. A zero means no retained reportable call on the confirmed assay. Locus-level sensitivity and coverage are unavailable from a generic MAF. The live interface requires independent callable-gene and report completeness evidence before assigning zeros. [Pinned METABRIC DataHub release](https://github.com/cBioPortal/datahub/tree/86690e1ed9752b1dcd50b5657f5f05eafa4b6b78/public/brca_metabric) · [Original assay record](https://ega-archive.org/datasets/EGAD00001002115)

The gene universe is the exact ordered 168-symbol footprint in `featureSpec.genes`. Four Reactome 92 member sets are intersected with that universe using pinned HGNC approvals (2026-12-01). With universe size N = 168, pathway size K, total mutated model genes n, and mutated members k, the feature is `-hypergeom.logsf(k-1, N, K, n) / log(10)`. This takes the inclusive raw upper tail, including zero for no overlap (stored as IEEE negative zero). There is no testing correction, q-value, significance gate, or cohort-fitted pathway normalization. Pathway features depend on total burden as well as pathway hits. Reference membership and order are rechecked against the pinned archive. [Frozen training protocol](PHASE3_COMPETITION_EVALUATION.md)

All raw inputs are float64. The artifact applies the mean and scale fitted on cohorts 1–3 by position, then casts the standardized tree inputs to float32. Its 45 depth-one stumps add their learning-rate-weighted leaf values to the saved intercept. A cohort-5 offset calibrates the logit. The sigmoid provides the Basal probability and `>= 0.16663758720441166` gives Basal. The development-cohort calibration and threshold are frozen. No fitting occurs in live inference. The clinical endpoint, patient identity, cohort, split membership and labels were used for historical selection, fitting or evaluation and never enter the feature vector. Expression or outcome-derived values, direct Reactome counts, STRING diffusion, SBS96 and ID83 are absent from the artifact's input order.

Live HGNC resolution prefers an exact approved symbol, then a unique previous symbol or alias from the verified release. An ambiguous or unmapped qualifying annotation cannot establish a model gene and blocks scoring. The historical `MLL2` symbol is recorded as unresolved and ignored because both pinned candidates are outside the model. The other four legacy exclusions resolve to excluded panel genes. Live aliases add an input normalization step. Historical training used literal symbols. The replay verifies that this distinction leaves all 235 historical inputs unchanged. The MAF's gene calls come from the attested annotation pipeline. HGNC resolves names, and the adapter assigns no genes by proximity. Authenticating annotation provenance, verifying a compatible variant-calling/reporting pipeline and establishing sample-level callability require information outside the MAF. [GDC MAF specification](https://docs.gdc.cancer.gov/Data/File_Formats/MAF_Format/)

## Validation and applicability

- The pinned historical MAF contained 1,960 rows for the 235 held-out specimens. Rebuilding the reports produced 1,365 distinct qualifying calls and one specimen with no active features. All 40,420 float64 feature values matched the original training pipeline's recomputed feature values bit-for-bit. The saved probabilities matched with maximum absolute difference 0.0 at a predeclared comparison tolerance of 1e-12, with zero relative tolerance. The replay checks the holdout ID-set hash, uses the original patient ordering, and publishes only aggregates. The original frozen feature-table comparison is **BLOCKED** because the repository contains probabilities and labels but no Phase 3 feature matrix. The available raw records are curated MAF calls. Reads and sample-level callable loci were unavailable.
- The indexed GRCh37 reference check found zero mismatches across 1,890 historical calls with a reference allele. The remaining 70 rows were insertions represented with an empty reference allele and were checked for interval and allele structure.
- The public maftools TCGA-LAML MAF provides a real, independent rejection smoke test. Its header lacks `End_Position`, and its assay metadata are incompatible. No probability was generated. The synthetic tests cover eligible panel records and rejection of incompatible WGS-style records. Neither smoke test establishes external METABRIC feature equivalence. [Independent MAF source](https://github.com/PoisonAlien/maftools/blob/master/inst/extdata/tcga_laml.maf.gz)
- GRCh38, WGS, WES, other panels, unknown metadata, and specimens outside primary breast tumors cannot be scored. Even the same gene list can yield a different burden under different target territory, report filters, coverage or calling practice. A WGS/WES subset cannot stand in for the original assay. The subtype probability is suitable for research investigation with a compatible specimen. Clinical and external calibration remain unverified.
- VCF currently returns `unsupported_format`. The existing signature VCF adapter extracts genomic alleles and strips annotation/sample information needed by this classifier. A trusted upstream workflow must produce a compatible annotated, somatic, sample-bound MAF. No signature exposures are computed.
- The explanation reports exact per-stump logit increments. A gene contribution can reflect either branch of a binary indicator. An ORA contribution reflects a derived enrichment feature. Counterfactual generation returns `unsupported` because an upstream gene change can alter several ORA inputs together.

## Benchmark and checks

The results JSON records p50, p95, and peak traced Python allocations for application-cold resource loading, warm feature generation, prediction, and explanation. Cold trials clear the application caches but keep the process and OS cache. Warm stages are timed separately using a two-gene synthetic input. Warm feature timing starts from the affected-gene set and excludes file ingestion. RSS before and after is reported separately. The memory peak excludes untraced native allocations.

| Stage | Trials | p50 (ms) | p95 (ms) | Peak traced Python bytes |
|---|---:|---:|---:|---:|
| Cold model and reference loading | 20 | 1,826.764 | 2,273.853 | 81,115,692 |
| Warm feature generation | 100 | 1.707 | 3.507 | 65,331 |
| Warm prediction | 100 | 0.155 | 0.297 | 5,376 |
| Warm explanation | 100 | 0.683 | 1.349 | 21,320 |

## Feature feasibility matrix

Each numbered row is the exact artifact column. **G** means a positive indicator is MAF-computable when the call already uses an approved symbol, HGNC is required to resolve an alias, and absence requires extra assay/report evidence. **R** means a derived feature requires external reference annotations and assay/report evidence through all 168 gene indicators. For both classes, values are unavailable when the corresponding evidence is missing. The raw dtype is float64 and every row receives the same per-column saved-standardization then float32 tree conversion described above.

| Index (1-based) | Exact feature name | Feasibility | Raw encoding |
|---:|---|:---:|---|
| 1 | `gene:ACVRL1` | G | 0 or 1 |
| 2 | `gene:AFF2` | G | 0 or 1 |
| 3 | `gene:AGMO` | G | 0 or 1 |
| 4 | `gene:AGTR2` | G | 0 or 1 |
| 5 | `gene:AHNAK` | G | 0 or 1 |
| 6 | `gene:AHNAK2` | G | 0 or 1 |
| 7 | `gene:AKAP9` | G | 0 or 1 |
| 8 | `gene:AKT1` | G | 0 or 1 |
| 9 | `gene:AKT2` | G | 0 or 1 |
| 10 | `gene:ALK` | G | 0 or 1 |
| 11 | `gene:APC` | G | 0 or 1 |
| 12 | `gene:ARID1A` | G | 0 or 1 |
| 13 | `gene:ARID1B` | G | 0 or 1 |
| 14 | `gene:ARID2` | G | 0 or 1 |
| 15 | `gene:ARID5B` | G | 0 or 1 |
| 16 | `gene:ASXL1` | G | 0 or 1 |
| 17 | `gene:ASXL2` | G | 0 or 1 |
| 18 | `gene:ATR` | G | 0 or 1 |
| 19 | `gene:BAP1` | G | 0 or 1 |
| 20 | `gene:BCAS3` | G | 0 or 1 |
| 21 | `gene:BIRC6` | G | 0 or 1 |
| 22 | `gene:BRAF` | G | 0 or 1 |
| 23 | `gene:BRCA1` | G | 0 or 1 |
| 24 | `gene:BRCA2` | G | 0 or 1 |
| 25 | `gene:BRIP1` | G | 0 or 1 |
| 26 | `gene:CACNA2D3` | G | 0 or 1 |
| 27 | `gene:CASP8` | G | 0 or 1 |
| 28 | `gene:CBFB` | G | 0 or 1 |
| 29 | `gene:CCND3` | G | 0 or 1 |
| 30 | `gene:CDH1` | G | 0 or 1 |
| 31 | `gene:CDKN1B` | G | 0 or 1 |
| 32 | `gene:CDKN2A` | G | 0 or 1 |
| 33 | `gene:CHD1` | G | 0 or 1 |
| 34 | `gene:CHEK2` | G | 0 or 1 |
| 35 | `gene:CLK3` | G | 0 or 1 |
| 36 | `gene:CLRN2` | G | 0 or 1 |
| 37 | `gene:COL12A1` | G | 0 or 1 |
| 38 | `gene:COL22A1` | G | 0 or 1 |
| 39 | `gene:COL6A3` | G | 0 or 1 |
| 40 | `gene:CTCF` | G | 0 or 1 |
| 41 | `gene:CTNNA1` | G | 0 or 1 |
| 42 | `gene:CTNNA3` | G | 0 or 1 |
| 43 | `gene:DCAF4L2` | G | 0 or 1 |
| 44 | `gene:DNAH11` | G | 0 or 1 |
| 45 | `gene:DNAH2` | G | 0 or 1 |
| 46 | `gene:DNAH5` | G | 0 or 1 |
| 47 | `gene:DTWD2` | G | 0 or 1 |
| 48 | `gene:EGFR` | G | 0 or 1 |
| 49 | `gene:EP300` | G | 0 or 1 |
| 50 | `gene:ERBB2` | G | 0 or 1 |
| 51 | `gene:ERBB3` | G | 0 or 1 |
| 52 | `gene:ERBB4` | G | 0 or 1 |
| 53 | `gene:FAM20C` | G | 0 or 1 |
| 54 | `gene:FANCA` | G | 0 or 1 |
| 55 | `gene:FANCD2` | G | 0 or 1 |
| 56 | `gene:FBXW7` | G | 0 or 1 |
| 57 | `gene:FLT3` | G | 0 or 1 |
| 58 | `gene:FOXO1` | G | 0 or 1 |
| 59 | `gene:FOXO3` | G | 0 or 1 |
| 60 | `gene:FOXP1` | G | 0 or 1 |
| 61 | `gene:FRMD3` | G | 0 or 1 |
| 62 | `gene:GATA3` | G | 0 or 1 |
| 63 | `gene:GH1` | G | 0 or 1 |
| 64 | `gene:GLDC` | G | 0 or 1 |
| 65 | `gene:GPR32` | G | 0 or 1 |
| 66 | `gene:GPS2` | G | 0 or 1 |
| 67 | `gene:HDAC9` | G | 0 or 1 |
| 68 | `gene:HERC2` | G | 0 or 1 |
| 69 | `gene:HRAS` | G | 0 or 1 |
| 70 | `gene:JAK1` | G | 0 or 1 |
| 71 | `gene:KDM3A` | G | 0 or 1 |
| 72 | `gene:KDM6A` | G | 0 or 1 |
| 73 | `gene:KLRG1` | G | 0 or 1 |
| 74 | `gene:KMT2C` | G | 0 or 1 |
| 75 | `gene:KRAS` | G | 0 or 1 |
| 76 | `gene:L1CAM` | G | 0 or 1 |
| 77 | `gene:LAMA2` | G | 0 or 1 |
| 78 | `gene:LAMB3` | G | 0 or 1 |
| 79 | `gene:LDLRAP1` | G | 0 or 1 |
| 80 | `gene:LIFR` | G | 0 or 1 |
| 81 | `gene:LIPI` | G | 0 or 1 |
| 82 | `gene:MAGEA8` | G | 0 or 1 |
| 83 | `gene:MAP2K4` | G | 0 or 1 |
| 84 | `gene:MAP3K1` | G | 0 or 1 |
| 85 | `gene:MAP3K10` | G | 0 or 1 |
| 86 | `gene:MAP3K13` | G | 0 or 1 |
| 87 | `gene:MBL2` | G | 0 or 1 |
| 88 | `gene:MEN1` | G | 0 or 1 |
| 89 | `gene:MTAP` | G | 0 or 1 |
| 90 | `gene:MUC16` | G | 0 or 1 |
| 91 | `gene:MYH9` | G | 0 or 1 |
| 92 | `gene:MYO1A` | G | 0 or 1 |
| 93 | `gene:MYO3A` | G | 0 or 1 |
| 94 | `gene:NCOA3` | G | 0 or 1 |
| 95 | `gene:NCOR1` | G | 0 or 1 |
| 96 | `gene:NCOR2` | G | 0 or 1 |
| 97 | `gene:NDFIP1` | G | 0 or 1 |
| 98 | `gene:NEK1` | G | 0 or 1 |
| 99 | `gene:NF1` | G | 0 or 1 |
| 100 | `gene:NF2` | G | 0 or 1 |
| 101 | `gene:NOTCH1` | G | 0 or 1 |
| 102 | `gene:NPNT` | G | 0 or 1 |
| 103 | `gene:NR2F1` | G | 0 or 1 |
| 104 | `gene:NR3C1` | G | 0 or 1 |
| 105 | `gene:NRAS` | G | 0 or 1 |
| 106 | `gene:NRG3` | G | 0 or 1 |
| 107 | `gene:NT5E` | G | 0 or 1 |
| 108 | `gene:OR6A2` | G | 0 or 1 |
| 109 | `gene:PALLD` | G | 0 or 1 |
| 110 | `gene:PBRM1` | G | 0 or 1 |
| 111 | `gene:PDE4DIP` | G | 0 or 1 |
| 112 | `gene:PIK3CA` | G | 0 or 1 |
| 113 | `gene:PIK3R1` | G | 0 or 1 |
| 114 | `gene:PPP2CB` | G | 0 or 1 |
| 115 | `gene:PPP2R2A` | G | 0 or 1 |
| 116 | `gene:PRKACG` | G | 0 or 1 |
| 117 | `gene:PRKCE` | G | 0 or 1 |
| 118 | `gene:PRKCQ` | G | 0 or 1 |
| 119 | `gene:PRKCZ` | G | 0 or 1 |
| 120 | `gene:PRKG1` | G | 0 or 1 |
| 121 | `gene:PRPS2` | G | 0 or 1 |
| 122 | `gene:PRR16` | G | 0 or 1 |
| 123 | `gene:PTEN` | G | 0 or 1 |
| 124 | `gene:PTPN22` | G | 0 or 1 |
| 125 | `gene:PTPRD` | G | 0 or 1 |
| 126 | `gene:PTPRM` | G | 0 or 1 |
| 127 | `gene:RASGEF1B` | G | 0 or 1 |
| 128 | `gene:RB1` | G | 0 or 1 |
| 129 | `gene:ROS1` | G | 0 or 1 |
| 130 | `gene:RPGR` | G | 0 or 1 |
| 131 | `gene:RUNX1` | G | 0 or 1 |
| 132 | `gene:RYR2` | G | 0 or 1 |
| 133 | `gene:SBNO1` | G | 0 or 1 |
| 134 | `gene:SETD1A` | G | 0 or 1 |
| 135 | `gene:SETD2` | G | 0 or 1 |
| 136 | `gene:SETDB1` | G | 0 or 1 |
| 137 | `gene:SF3B1` | G | 0 or 1 |
| 138 | `gene:SGCD` | G | 0 or 1 |
| 139 | `gene:SHANK2` | G | 0 or 1 |
| 140 | `gene:SIAH1` | G | 0 or 1 |
| 141 | `gene:SIK1` | G | 0 or 1 |
| 142 | `gene:SIK2` | G | 0 or 1 |
| 143 | `gene:SMAD2` | G | 0 or 1 |
| 144 | `gene:SMAD4` | G | 0 or 1 |
| 145 | `gene:SMARCB1` | G | 0 or 1 |
| 146 | `gene:SMARCC1` | G | 0 or 1 |
| 147 | `gene:SMARCC2` | G | 0 or 1 |
| 148 | `gene:SMARCD1` | G | 0 or 1 |
| 149 | `gene:SPACA1` | G | 0 or 1 |
| 150 | `gene:STAB2` | G | 0 or 1 |
| 151 | `gene:STK11` | G | 0 or 1 |
| 152 | `gene:STMN2` | G | 0 or 1 |
| 153 | `gene:SYNE1` | G | 0 or 1 |
| 154 | `gene:TAF1` | G | 0 or 1 |
| 155 | `gene:TAF4B` | G | 0 or 1 |
| 156 | `gene:TBL1XR1` | G | 0 or 1 |
| 157 | `gene:TBX3` | G | 0 or 1 |
| 158 | `gene:TG` | G | 0 or 1 |
| 159 | `gene:THADA` | G | 0 or 1 |
| 160 | `gene:THSD7A` | G | 0 or 1 |
| 161 | `gene:TP53` | G | 0 or 1 |
| 162 | `gene:TTYH1` | G | 0 or 1 |
| 163 | `gene:UBR5` | G | 0 or 1 |
| 164 | `gene:USH2A` | G | 0 or 1 |
| 165 | `gene:USP28` | G | 0 or 1 |
| 166 | `gene:USP9X` | G | 0 or 1 |
| 167 | `gene:UTRN` | G | 0 or 1 |
| 168 | `gene:ZFP36L1` | G | 0 or 1 |
| 169 | `ora:R-HSA-109581` | R | ?log10(p), 8 members |
| 170 | `ora:R-HSA-1640170` | R | ?log10(p), 18 members |
| 171 | `ora:R-HSA-73894` | R | ?log10(p), 10 members |
| 172 | `ora:R-HSA-9006934` | R | ?log10(p), 25 members |

### Reproduction

Run from the repository root, with the pinned mutation and annotation files already cached. The historical audit reads the pinned METABRIC cohort inputs strictly for offline evaluation. The live CLI has no dependency on those cohort files.

```powershell
python -m pip install --target "$env:TEMP/med03-api-deps" -r ml/requirements-api.txt
$env:PYTHONPATH = "$env:TEMP/med03-api-deps;$pwd/ml/tests;$pwd/ml;$pwd"
$env:MED03_NO_TRAIN = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -m pytest --import-mode=importlib -q -ra
python -B contracts/python/validate.py
python -m ruff check --no-cache ml/prediction ml/signatures/input_parser.py
python -m ruff format --check --no-cache ml/prediction ml/signatures/input_parser.py
curl.exe -fLsS -o "$env:TEMP/med03-tcga-laml.maf.gz" 'https://raw.githubusercontent.com/PoisonAlien/maftools/master/inst/extdata/tcga_laml.maf.gz'
python -B -m ml.prediction.maf_compatibility_audit --external-maf "$env:TEMP/med03-tcga-laml.maf.gz" --reference-fasta ml/signatures/pcawg_cache/genome.fa |
    Set-Content -Encoding utf8 "$env:TEMP/med03-audit.json"
foreach ($section in 'signatures', 'panel', 'pathways') {
    python -B -m ml.profiling.benchmark $section "$env:TEMP/med03-live-$section.json"
}
@'
import json
import os
from pathlib import Path

expected = json.loads(Path('ml/profiling/performance.json').read_text())['before']
actual = {}
for section in ('signatures', 'panel', 'pathways'):
    source = Path(os.environ['TEMP']) / f'med03-live-{section}.json'
    actual.update(json.loads(source.read_text())['results'])
assert actual.keys() == expected.keys()
for name in expected:
    assert actual[name]['outputSHA256'] == expected[name]['outputSHA256'], name
print(f'{len(actual)} frozen fingerprints matched')
'@ | python -B -
```

The full Python suite passed **259 tests**, including **30** new inference cases. All **15** frozen profiling fingerprints matched. Contract validation passed **29 schemas and 68 fixtures**. Ruff lint and format checks passed for all prediction files and the shared parser. The whole-ML Ruff run reported 13 pre-existing findings in the evaluation and application test files. The frozen model SHA-256 values are `3b937656d88a4fb73aebced0a154523180d5317cb688357e686aa6e95eefcf7d` for 0.1.0 and `115e0f6b0ae08467a6ae84321f40c94ab350fc78a1f8aba0ffc93f12f7923158` for 0.2.0-research.

### Modified files

- `ml/signatures/input_parser.py` shares the existing MAF table and allele rules with the prediction adapter.
- `ml/prediction/maf_inference.py` provides the typed inference and CLI entry points.
- `ml/prediction/maf_compatibility_audit.py` reproduces the historical replay, independent smoke check and benchmark.
- `ml/prediction/tests/test_maf_inference.py` covers live inference and its refusal paths.
- `ml/prediction/MAF_COMPATIBILITY_REPORT.md`, `ml/prediction/MAF_INTEGRATION.md` and `ml/prediction/maf_compatibility_results.json` record the compatibility findings, integration proposal and measured results.
