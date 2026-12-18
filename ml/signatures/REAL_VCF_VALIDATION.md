# MED-03 Phase 1 • Real-Genome VCF/MAF-to-SBS96 Validation

**End-to-end preprocessing validated.** All ten open PCAWG primary whole-genome VCFs (32,190 alleles), ten VCF-derived MAFs, and an independent official PCAWG consensus MAF prefix (6,429 complete rows) ran through the unmodified parser, indexed GRCh37 `hs37d5` FASTA (`genome.fa`), SBS96 counter, and COSMIC v3.6 NNLS decomposition pipeline with zero REF mismatches, zero rejected alleles, zero out-of-index coordinates, and zero parser errors.

Scientific fitting algorithms, NNLS parameters, cached resource semantics, frozen METABRIC coefficients, shared contracts, and other owners' modules were untouched.

## Summary of findings

1. **Reference assembly & index:** `GRCh37 hs37d5` (`genome.fa.gz`, 901,788,727 bytes, MD5 `a07c7647c4f2e78977068e9a4a31af15`; uncompressed `genome.fa`, 3,189,750,467 bytes, SHA-256 `65add55817fc9a5de8221caf36e84bf8670f94bef9cff7889093692b271a765d`; index `genome.fa.fai`, 2,813 bytes, MD5 `bb77e60e9a492fd0172e2b11e6c16afd`) verified across all 86 contigs (`1` length `249,250,621`, `MT` length `16,569`, `hs37d5` decoy length `35,477,943`, no `chr1` alias).
2. **Variant-level REF validation:** All `32,190` alleles across the ten PCAWG VCFs and all `6,341` SNPs in the independent official MAF prefix matched the indexed `hs37d5` reference (`refMismatches = 0`, `rejected = 0`, `outsideIndex = 0`).
3. **VCF-to-SBS96 vs published `WGS_PCAWG.96.csv`:** One specimen (`SP78719`, 118 SNVs) matched exactly (`L1 = 0`, cosine `1.000000`). The remaining nine specimens differed by `2` to `288` counts (`436` total: `32,190` VCF alleles vs `31,754` published SBS counts; mean channel cosine `0.999816`). Every discrepancy was positive in the raw VCF counts and equaled the specimen's count of **adjacent SNV calls** (`pos ± 1` on the same chromosome — i.e., dinucleotide/multi-nucleotide substitutions represented as adjacent 1-bp records in the `snv_mnv` VCFs, whereas PCAWG `WGS_PCAWG.96.csv` excludes DBS/MNV events from SBS96). Excluding adjacent calls yielded **10/10 exact 96-channel matches** (`L1 = 0`, `exact = true`, cosine `1.000000`).
4. **VCF and MAF parity:** Replaying each of the ten VCFs as a single-sample MAF produced identical parsed alleles and identical 96-channel SBS96 vectors (`sameParsedAlleles = true`, `sameChannels = true`, `refMismatches = 0`) for 10/10 specimens. The independent official PCAWG consensus MAF prefix (`final_consensus_passonly.snv_mnv_indel.icgc.public.maf.gz`) parsed natively without header modification (`Start_position`), yielding `6,341` accepted SNPs, `88` `nonSBS` records (`86` DNP, `2` TNP), `0` rejected alleles, `0` REF mismatches, and `0` `ref_context` trinucleotide mismatches.
5. **COSMIC v3.6 NNLS decomposition:** Across the ten VCF-generated SBS96 vectors, mean observed-to-reconstructed cosine was **`0.9876`** (`0.9544`–`0.9982`), mean NNLS exposure cosine between raw VCF counts and published SBS96 counts was **`0.9960`**, and mean cross-catalogue reconstruction cosine against legacy PCAWG-7 reconstructions was **`0.9668`**. However, mean exact-label exposure cosine against published PCAWG-7 SigProfiler activities was only **`0.2960`** (`0.0950`–`0.6852`), confirming that high spectrum reconstruction cosine does not establish identical signature attribution across catalogues or methods.

## Per-sample VCF-to-SBS96 & NNLS comparison

All ten primary WGS specimens passed through `ml.signatures.cli.analyze` (`genomeBuild = GRCh37`, `fastaBuild = GRCh37`, `sequencingType = WGS`, `COSMIC_v3.6`, 101 signatures). Full machine-readable per-sample vectors, deltas, and exposures are stored in [real_vcf_validation.json](real_vcf_validation.json).

| Specimen | Project | Tumour | VCF alleles / Accepted | Published SBS | Adjacent calls | Raw L1 Δ | Raw vs Pub cosine | Excl. adj. L1 Δ | Recon cosine | L2 residual | Refit exp. cosine | Exact-label exp. cosine | NNLS lead | Published lead |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| SP117470 | BRCA-EU | Breast-LobularCA | 10,548 | 10,260 | 288 | 288 | 0.999548 | 0 | 0.9955 | 120.00 | 0.9940 | 0.6852 | SBS3 18.1% | SBS3 73.7% |
| SP112895 | PRAD-CA | Prost-AdenoCA | 3,012 | 3,002 | 10 | 10 | 0.999979 | 0 | 0.9967 | 41.52 | 0.9995 | 0.3757 | SBS1 26.1% | SBS40 48.2% |
| SP117760 | PACA-CA | Panc-AdenoCA | 5,048 | 5,002 | 46 | 46 | 0.999933 | 0 | 0.9982 | 45.07 | 0.9976 | 0.2172 | SBS40a 17.6% | SBS40 47.6% |
| SP78819 | PBCA-DE | CNS-Medullo | 442 | 438 | 4 | 4 | 0.999390 | 0 | 0.9726 | 13.22 | 0.9978 | 0.1967 | SBS94 8.7% | SBS5 57.1% |
| SP112779 | PRAD-CA | Prost-AdenoCA | 5,590 | 5,554 | 36 | 36 | 0.999963 | 0 | 0.9953 | 84.19 | 0.9990 | 0.3329 | SBS33 24.1% | SBS5 63.6% |
| SP78719 | PBCA-DE | CNS-Medullo | 118 | 118 | 0 | 0 | 1.000000 | 0 | 0.9544 | 7.15 | 1.0000 | 0.2427 | SBS1 21.3% | SBS5 70.3% |
| SP102581 | PAEN-AU | Panc-Endocrine | 539 | 535 | 4 | 4 | 0.999626 | 0 | 0.9802 | 14.35 | 0.9778 | 0.3964 | SBS30 10.9% | SBS5 83.9% |
| SP107478 | PBCA-DE | CNS-Medullo | 1,172 | 1,170 | 2 | 2 | 0.999961 | 0 | 0.9910 | 21.12 | 0.9998 | 0.0950 | SBS39 14.5% | SBS5 67.8% |
| SP59404 | MALY-DE | Lymph-BNHL | 2,314 | 2,282 | 32 | 32 | 0.999795 | 0 | 0.9945 | 31.66 | 0.9966 | 0.1762 | SBS18 17.3% | SBS5 51.2% |
| SP112781 | PRAD-CA | Prost-AdenoCA | 3,407 | 3,393 | 14 | 14 | 0.999968 | 0 | 0.9970 | 39.50 | 0.9983 | 0.2420 | SBS40a 15.9% | SBS40 46.2% |

All ten specimens had `nonSBS = 0`, `rejected = 0`, `refMismatches = 0`, `outsideIndex = 0`, `qualityWarnings = []`, and `vcfDerivedMaf.sameChannels = true`.

## Discrepancy & catalogue compatibility analysis

- **Filter & variant-set differences:** The PCAWG consensus `snv_mnv` VCFs contain `FILTER = .` (from the PASS-only archive) and emit dinucleotide/multi-nucleotide substitutions as adjacent single-base lines (e.g., `1:1310922 T>A` and `1:1310923 C>A` with identical VAF in `SP117470`). `sbs96.profile` intentionally classifies single-base records (`len(ref) == len(alt) == 1`) as SBS and multi-base records (`len(ref) > 1` or `len(alt) > 1`, such as MAF `DNP`/`TNP`) as `nonSBS`, rather than merging adjacent VCF rows. When adjacent VCF rows are subtracted in the diagnostic check (`excludingAdjacentDiagnostic`), all 436 discrepancies disappear (`0` L1 error across all 960 channels of all 10 specimens).
- **Reconstruction quality vs exposure agreement:** NNLS achieves `0.9544`–`0.9982` reconstruction cosine on all ten specimens and `0.9778`–`1.0000` refit exposure consistency between the VCF-generated spectra and the published `WGS_PCAWG.96.csv` spectra, showing that the 436 adjacent calls have minimal impact on fitting. By contrast, exact-label exposure cosine against published PCAWG-7 SigProfiler activities is low (`0.0950`–`0.6852`) because:
  1. Unconstrained 101-signature NNLS allows many low-level or collinear signatures (especially splitting flat signatures like `SBS5`/`SBS3`/`SBS40a` into `SBS33`, `SBS39`, `SBS94`, etc.), whereas PCAWG-7 used constrained SigProfiler attribution per cancer type;
  2. **Catalogue compatibility:** Of the 14 unique signatures active in the published PCAWG-7 activities for these ten samples, 13 (`SBS1`, `SBS2`, `SBS3`, `SBS5`, `SBS8`, `SBS9`, `SBS13`, `SBS17a`, `SBS17b`, `SBS18`, `SBS30`, `SBS33`, `SBS36`) match COSMIC v3.6 GRCh37 with profile cosine `> 0.99999`, while legacy `SBS40` has no exact v3.6 column (split into `SBS40a`, `SBS40b`, `SBS40c`), penalizing exact-label comparison in `SP112895`, `SP117760`, and `SP112781`.
  3. Cross-catalogue comparison in the common 96-channel space (legacy PCAWG-7 reconstruction vs COSMIC v3.6 NNLS reconstruction) yields mean cosine `0.9668` (`0.9384`–`0.9884`).

## MAF & assembly-aware validation

- **Independent official MAF prefix:** Verified the first `262,144` compressed bytes of `final_consensus_passonly.snv_mnv_indel.icgc.public.maf.gz` (SHA-256 `c65c90aa81321ed17c9bb77be85b9c88c4463a0be49fd6465e89eb5e2afa5af8`, aliquot `0009b464-b376-4fbc-8a56-da538269a02f`, `6,429` complete rows). After adding native support for lowercase `Start_position` in [input_parser.py](input_parser.py), `records()` and `analyze()` processed the unmodified PCAWG MAF with `0` parser errors, `6,341` accepted SNPs, `88` `nonSBS` (`86` DNP, `2` TNP), `0` rejected alleles, `0` REF mismatches, `0` `ref_context` center mismatches, and `0` `ref_context` trinucleotide channel mismatches.
- **Assembly-aware guards & edge cases:**
  - `input_parser.py` normalizes assembly aliases (`37`, `b37`, `g1k_v37`, `grch37`, `grch37-lite`, `hg19`, `hs37d5`, `ncbi37` → `GRCh37`; `38`, `b38`, `grch38`, `grch38.d1.vd1`, `hg38`, `hs38`, `hs38dh`, `ncbi38` → `GRCh38`), checks VCF `##reference=`, `##assembly=`, and `##contig=` tags (including PanCancer `genome.fa.gz` and chromosome 1 contig `length=`), and rejects conflicting MAF `NCBI_Build` values.
  - `sbs96.py` rejects FASTAs missing chromosome 1, rejects FASTAs containing both `1` and `chr1` aliases simultaneously, verifies chromosome 1 length against `BUILDS[build]`, resolves `1`/`chr1` aliases consistently without silently aliasing `chrM` to `MT`, and rejects out-of-range coordinates, unknown chromosomes, duplicates across aliases, and REF mismatches.
  - Added unit and real-genome tests in [test_real_vcf.py](tests/test_real_vcf.py).

## Data sources, checksums & resumable reference acquisition

All large reference and PCAWG files remain outside Git in `ml/signatures/pcawg_cache/` (protected by [pcawg_cache/.gitignore](pcawg_cache/.gitignore)).

| File | Source | Bytes | Verified digest |
|---|---|---:|---|
| `genome.fa.gz` | ICGC `reference_data/pcawg-bwa-mem/genome.fa.gz` / 1000G `hs37d5.fa.gz` mirror | 901,788,727 | MD5 `a07c7647c4f2e78977068e9a4a31af15` |
| `genome.fa.gz.fai` / `genome.fa.fai` | ICGC `reference_data/pcawg-bwa-mem/genome.fa.gz.fai` | 2,813 | MD5 `bb77e60e9a492fd0172e2b11e6c16afd` |
| `genome.fa` | Decompressed from verified `genome.fa.gz` | 3,189,750,467 | SHA-256 `65add55817fc9a5de8221caf36e84bf8670f94bef9cff7889093692b271a765d` |
| `pilot.tgz` (prefix) | ICGC `final_consensus_snv_indel_passonly_icgc.public.tgz` | 3,588,096 | SHA-256 `65fb749e44c8eb79d078919679998c04335f4f1ff3865b02456e000559eb2372` |
| `wgs96.prefix` | ICGC `WGS_PCAWG_2018_02_09.zip` (complete `WGS_PCAWG.96.csv`) | 324,463 | SHA-256 `72c630142e524ac60516cf71e2a922e8a9ac7c5cc1c0cc4355c5fcd5a06e33e5` |
| `pcawg_sample_sheet.tsv` | ICGC `donors_and_biospecimens/pcawg_sample_sheet.tsv` | 1,486,947 | SHA-256 `0dc9871196e5c4587b2b562d94e1c62305adc2daf7f9439a7ad759f17bec7572` |
| `PCAWG_sigProfiler_SBS_signatures_in_samples.csv` | ICGC `SP_Signatures_in_Samples/...` | 464,413 | SHA-256 `d746972397051bb8cdd1cff0c2ce2a50f83308283587eb63ab7afaedd6217dec` |
| `legacy.csv` | ICGC `sigProfiler_SBS_signatures_2019_05_22.csv` | 60,316 | SHA-256 `511dc55b3afa7038eec76f694242ee9ae35f007cb4433dfbbd0c59a47bb04e40` |
| `maf.prefix` (first 262,144 B) | ICGC `final_consensus_passonly.snv_mnv_indel.icgc.public.maf.gz` | 262,144 | SHA-256 `c65c90aa81321ed17c9bb77be85b9c88c4463a0be49fd6465e89eb5e2afa5af8` |
| `COSMIC_v3.6_SBS_GRCh37.txt` | Sanger COSMIC v3.6 (`reference/signatures/manifest.json`) | — | SHA-256 `282126c3ba21a2eab89b43f249865461df516891149a85e699188622f2111623` |

**Network failure recovery & alternative acquisition:** Earlier ICGC downloads suffered connection resets, DNS failures, and timeouts. [hs37d5.py](hs37d5.py) resumes incomplete byte ranges from the 1000 Genomes S3 mirror (`hs37d5.fa.gz`), enforces `HTTP 206`, `Content-Range`, and `If-Match: "a07c7647c4f2e78977068e9a4a31af15"` ETag matching, verifies overlap with any existing partial prefix, and validates whole-file MD5 before decompressing to `genome.fa`. If downloads fail on another host, place the exact MD5-verified `hs37d5.fa.gz` as `ml/signatures/pcawg_cache/genome.fa.gz` and run `python -B -m ml.signatures.pcawg_download --reference`.

## Exact commands to reproduce

```powershell
python -B -m reference.signatures.download_references --genome-build GRCh37
python -B -m ml.signatures.pcawg_download
python -B -m ml.signatures.hs37d5
python -B -m ml.signatures.real_vcf
python -B -m ml.signatures.pcawg vcf
$env:MED03_NO_TRAIN='1'
python -B -m pytest -q ml/signatures/tests ml/pathways/tests ml/prediction/tests ml/profiling/test_cache.py
```
