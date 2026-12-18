# Phase 1 paired validation

**Keep NNLS as default.** Seed 42 reproduced every saved field for all 180 baseline samples. The optional 5% screen and refit raised passes from 129 to 134 and reduced spurious mass, but reduced mean exposure recovery in all three 100-SNV groups and lowered top-hit accuracy. Neither mean reached 0.90. No threshold search or truth-based candidate filtering was used. These are exploratory synthetic results using the same catalogue for generation and fitting, with eight possible generators and 101 fit candidates. No independent clinical validation.

## Audit findings

- All 96 channel names and order match the shared list. Both orientations passed for every channel. One-based POS maps to FASTA index POS minus one. REF is checked before counting. Missing flanks, ambiguity, duplicates and unsupported symbolic alleles are rejected. MNVs and indels remain separate. Dash insertions have no REF to verify.
- GRCh37 and GRCh38 passed separate checksum checks and have distinct 96 by 101 matrices. Labels determine row alignment before column normalization. Chromosome 1 length and REF checks cannot authenticate a whole FASTA. No patient FASTA was tested.
- The [COSMIC genome profiles](https://cancer.sanger.ac.uk/signatures/sbs/sbs36/) reflect genome trinucleotide frequencies. Declared non-WGS contexts are refused. Unknown context carries a warning and requires verification. Use single-sample prefiltered calls. VCF genotypes, FILTER, arbitrary metadata and capture opportunities are not inferred.
- Standalone JSON failed the strict shared shape as expected. The optional export passed the canonical SignatureResult validator on empty and nonempty synthetic inputs. No changes to shared contracts or routes. 19 module tests passed. The shared validator passed 28 schemas and 66 fixtures.

GRCh38 COSMIC v3.6, seed 42. Each cell contains 20 mixtures. Columns show mean exposure cosine, percentage reaching 0.90, and mean reconstructed spectrum cosine.

| SNVs | True signatures | NNLS exposure | Pass | Spectrum | Sparse exposure | Pass | Spectrum |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 1 | 0.7922 | 70.00% | 0.9593 | 0.7813 | 65.00% | 0.9514 |
| 100 | 3 | 0.6291 | 20.00% | 0.9431 | 0.6200 | 30.00% | 0.9311 |
| 100 | 5 | 0.5428 | 10.00% | 0.9440 | 0.5152 | 15.00% | 0.9268 |
| 1000 | 1 | 0.9956 | 100.00% | 0.9928 | 0.9993 | 100.00% | 0.9898 |
| 1000 | 3 | 0.9196 | 80.00% | 0.9937 | 0.9383 | 85.00% | 0.9878 |
| 1000 | 5 | 0.9013 | 65.00% | 0.9952 | 0.9173 | 75.00% | 0.9893 |
| 10000 | 1 | 0.9995 | 100.00% | 0.9988 | 1.0000 | 100.00% | 0.9984 |
| 10000 | 3 | 0.9928 | 100.00% | 0.9994 | 0.9979 | 100.00% | 0.9982 |
| 10000 | 5 | 0.9819 | 100.00% | 0.9993 | 0.9887 | 100.00% | 0.9971 |
| All | All | 0.8616 | 71.67% | 0.9806 | 0.8620 | 74.44% | 0.9744 |

## Active signature identification

| Method | Precision | Recall | F1 | False positive exposure | Exact set | Mean calls | Top hit |
|---|---:|---:|---:|---:|---:|---:|---:|
| nnls | 0.7250 | 0.7563 | 0.7109 | 0.2800 | 0.3000 | 3.4000 | 0.9556 |
| sparse05 | 0.7508 | 0.7563 | 0.7253 | 0.1675 | 0.3222 | 3.2833 | 0.9333 |

Calls require at least 5% fitted exposure. Truth includes every positive generating weight. Metrics are per-sample means with zero precision for no calls. False positive exposure includes all mass outside truth, even below threshold. Top hit checks the largest weight against truth.

## Zero exposure cosine

**nnls #3** (100 SNVs, spectrum cosine 0.9064). Truth SBS5 100.000%. All positive predictions follow.

SBS16 12.958%, SBS94 11.106%, SBS50 10.020%, SBS26 8.841%, SBS31 8.202%, SBS86 5.969%, SBS32 5.620%, SBS88 5.119%, SBS28 4.818%, SBS57 4.719%, SBS58 3.846%, SBS15 3.099%, SBS54 2.741%, SBS10b 2.727%, SBS112 2.267%, SBS7d 1.817%, SBS1 1.266%, SBS11 1.109%, SBS48 1.035%, SBS2 0.904%, SBS53 0.775%, SBS7b 0.584%, SBS87 0.383%, SBS113 0.076%

**nnls #17** (100 SNVs, spectrum cosine 0.8546). Truth SBS3 100.000%. All positive predictions follow.

SBS39 28.847%, SBS96 10.119%, SBS20 8.323%, SBS16 7.696%, SBS38 6.928%, SBS89 5.073%, SBS7c 4.940%, SBS99 4.867%, SBS97 4.283%, SBS50 3.264%, SBS60 2.492%, SBS37 2.284%, SBS84 1.900%, SBS22c 1.776%, SBS1 1.729%, SBS17a 1.425%, SBS87 1.146%, SBS55 0.813%, SBS43 0.789%, SBS8 0.661%, SBS91 0.405%, SBS22a 0.186%, SBS10b 0.054%

**nnls #19** (100 SNVs, spectrum cosine 0.8427). Truth SBS5 100.000%. All positive predictions follow.

SBS22c 29.754%, SBS96 14.796%, SBS7d 7.626%, SBS39 7.429%, SBS54 7.420%, SBS50 5.382%, SBS23 4.599%, SBS15 4.390%, SBS32 3.320%, SBS11 3.075%, SBS19 2.323%, SBS55 1.907%, SBS29 1.776%, SBS84 1.675%, SBS58 1.641%, SBS20 0.795%, SBS60 0.706%, SBS97 0.558%, SBS13 0.386%, SBS10b 0.383%, SBS28 0.060%

**sparse05 #3** (100 SNVs, spectrum cosine 0.8701). Truth SBS5 100.000%. All positive predictions follow.

SBS88 15.772%, SBS26 15.747%, SBS94 15.690%, SBS50 13.825%, SBS32 12.147%, SBS31 11.320%, SBS86 7.966%, SBS16 7.532%

**sparse05 #17** (100 SNVs, spectrum cosine 0.8196). Truth SBS3 100.000%. All positive predictions follow.

SBS39 33.452%, SBS89 21.394%, SBS96 19.970%, SBS20 10.344%, SBS16 8.384%, SBS38 6.457%

**sparse05 #19** (100 SNVs, spectrum cosine 0.7838). Truth SBS5 100.000%. All positive predictions follow.

SBS22c 35.191%, SBS96 21.634%, SBS39 13.580%, SBS50 12.108%, SBS7d 9.817%, SBS54 7.669%
