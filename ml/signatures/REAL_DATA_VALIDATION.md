# MED-03 Phase 1B | PCAWG open WGS pilot

**Partial validation.** Ten independent primary tumour VCFs passed parser checks. Fitting was validated on the same specimens' published SBS96 counts. The raw VCF-to-SBS96 path remains unverified. No WES data or inferred contexts were used.

## Results

The parser read 32,190 alleles with zero parser errors. The historical spectra totalled 31,754 SBSs and agreed in total with each specimen's published activity counts. The difference of 436 is unexplained. It is not a rejection count. Reference mismatches, non-SBS events, final rejections and channel-level concordance require the full FASTA.

Default NNLS against all 101 COSMIC v3.6 GRCh37 columns yielded mean observed-to-reconstructed spectrum cosine **0.9874** and no engine warnings. Mean cosine between historical and current reconstructed spectra was **0.9671**. Mean exact-label exposure cosine was **0.2781**. Only SP117470 shared its leading label, SBS3, with 17.1% estimated here versus 73.7% published. Good spectrum fit gave little assurance of the same attribution.

The table reports parsed alleles, published SBS count, observed-to-fit cosine, exposure cosine, and the largest fitted and historical fractions. Percentages are rounded.

| Specimen | Tumour | Parsed | SBS | Spectrum | Exposure | NNLS lead | Published lead |
|---|---|---:|---:|---:|---:|---|---|
| SP117470 | Breast-LobularCA | 10548 | 10260 | 0.9953 | 0.6577 | SBS3 17.1% | SBS3 73.7% |
| SP112895 | Prost-AdenoCA | 3012 | 3002 | 0.9967 | 0.3733 | SBS1 26.2% | SBS40 48.2% |
| SP117760 | Panc-AdenoCA | 5048 | 5002 | 0.9982 | 0.2155 | SBS40a 18.4% | SBS40 47.6% |
| SP78819 | CNS-Medullo | 442 | 438 | 0.9720 | 0.1976 | SBS94 8.3% | SBS5 57.1% |
| SP112779 | Prost-AdenoCA | 5590 | 5554 | 0.9953 | 0.3354 | SBS33 24.2% | SBS5 63.6% |
| SP78719 | CNS-Medullo | 118 | 118 | 0.9544 | 0.2427 | SBS1 21.3% | SBS5 70.3% |
| SP102581 | Panc-Endocrine | 539 | 535 | 0.9801 | 0.2195 | SBS30 11.5% | SBS5 83.9% |
| SP107478 | CNS-Medullo | 1172 | 1170 | 0.9910 | 0.0935 | SBS39 14.6% | SBS5 67.8% |
| SP59404 | Lymph-BNHL | 2314 | 2282 | 0.9941 | 0.1788 | SBS18 18.1% | SBS5 51.2% |
| SP112781 | Prost-AdenoCA | 3407 | 3393 | 0.9970 | 0.2671 | SBS1 15.9% | SBS40 46.2% |

## Interpretation

The historical PCAWG-7 SigProfiler activities have 65 columns. The companion whole-genome reference dated 2019-05-22 includes two additional columns. We normalized activity counts within specimens and compared the union of exact IDs with zero for absent labels. Of 14 historical IDs with activity, 13 had same-name profile cosine above 0.99999 after SBS96 label alignment and probability normalization. Historical SBS40 has no exact v3.6 column. We did not equate SBS40a/b/c with SBS40. The exact-label statistic therefore penalizes catalogue differences, especially for SP112895, SP117760 and SP112781. Cross-catalogue spectrum cosine compares the two reconstructions in the common 96-channel space.

Published activities are model estimates. Differences may reflect distinct candidate sets, processing, low counts and overlapping profiles. The ten specimens are an archive-order convenience sample. No clinical accuracy or generalization claim is supported.

## Access and provenance

The [ICGC documentation](https://docs.icgc-argo.org/docs/data-access/icgc-25k-data) replaces the retired DCC portal. The [callset README](https://object.genomeinformatics.org/icgc25k-open/PCAWG/consensus_snv_indel/README.md) marks the ICGC public PASS-only archive open. Anonymous access was verified. No separate permissive redistribution license was established. Acknowledge ICGC contributors, [PCAWG](https://doi.org/10.1038/s41586-020-1969-6) and the [mutational signatures working group](https://doi.org/10.1038/s41586-020-1943-3). Raw files remain ignored.

The first ten complete somatic SNV/MNV VCF members of the pinned 3,588,096-byte prefix were used, skipping tabix indexes. They use VCF 4.1 site records with the PanCancer genome.fa.gz reference. The PASS-only release supplies the filter selection. The VCF filename UUID matches exactly one whitelisted primary WGS aliquot in the sample sheet. Its specimen ID joins one activity row and the tumour-type plus specimen spectrum column. The WGS ZIP prefix includes the complete WGS_PCAWG.96.csv member with verified CRC. Prefix hashes apply only to fetched bytes. See [source manifest](pcawg_sources.json) and [sample manifest](pcawg_samples.json).

The [PCAWG reference README](https://object.genomeinformatics.org/icgc25k-open/PCAWG/reference_data/pcawg-bwa-mem/README.txt) identifies GRCh37 hs37d5. The official index passed MD5 and chromosome 1 length is 249,250,621. Repeated connection resets, DNS failures and timeouts interrupted both ICGC and the [1000 Genomes mirror](https://1000genomes.s3.amazonaws.com/technical/reference/phase2_reference_assembly_sequence/hs37d5.fa.gz). The compressed reference was incomplete. The downloader resumes by byte range and requires the official MD5 before decompression. Never feed partial files to the classifier.

## Reproduce from repository root

```powershell
python -m pip install -r requirements-ml.txt -r contracts/python/requirements.txt
python -B -m reference.signatures.download_references --genome-build GRCh37
python -B -m ml.signatures.pcawg_download
python -B -m ml.signatures.pcawg inventory
python -B -m ml.signatures.pcawg spectra
python -B -m pytest ml/signatures/tests -q
```

The run produced 22 passing tests including a data-dependent cohort test. The ignored pcawg_cache directory holds inventory.json and spectra.json with per-specimen exposures, calls at 5%, observed and reconstructed channels, L2 errors, warnings, historical activity and exposure differences. Downloads require HTTP Range support.

For the pending end-to-end validation, allow about 4.2 GB for the reference and run the following. The second command uses the existing analyze function and records rejection reasons, REF mismatches if present and absolute channel differences in vcf.json.

```powershell
python -B -m ml.signatures.pcawg_download --reference
python -B -m ml.signatures.pcawg vcf
```
