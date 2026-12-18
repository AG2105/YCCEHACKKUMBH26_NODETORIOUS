# MED-03 Phase 1

See [paired validation](VALIDATION.md) for audit findings and the zero-cosine cases. Run these from the repository root to repeat the comparison or save per-sample sparse results.

```powershell
python -m pip install -r contracts/python/requirements.txt
python -B -m ml.signatures.validation
python -B -m ml.signatures.cli benchmark --seed 42 --sparse --output sparse.json
python -B contracts/python/validate.py
```

The comparison verifies identical truth and observed SBS96 counts before scoring. Both commands support optional sparse fitting via the analyze and benchmark CLI subcommands with `--sparse`. A single NNLS screen retains weights at or above 5% of total, always keeping the largest, then refits once. No true complexity is supplied. Identification uses a 5% call threshold on final normalized exposures. The report defines the metrics.

For analyze, declare `--sequencing-type WGS` only for verified whole-genome inputs. Supported declarations include JSON sequencingType and sampleMetadata, VCF ##sequencingType and MAF Sequencing_Type. Missing context triggers a warning. Exome and panel fitting require different opportunity profiles and are unsupported.

Add `--analysis-id YOUR_ID` to analyze to emit the repository's validated v1 SignatureResult instead of local audit JSON. The export includes fractional weights, detected IDs at 5%, count spectra, absolute L2 error, null uncertainty and an empty indel array with a warning. Keep the standalone output separately for row diagnostics. No routes are registered.

Run from the repository root with Python 3.11+. No service or database is required.

```powershell
python -m pip install -r requirements-ml.txt
python -m reference.signatures.download_references --genome-build GRCh38
python -m reference.signatures.download_references --genome-build GRCh37
python -m pytest ml/signatures/tests -q
python -m ml.signatures.cli benchmark --genome-build GRCh38 --seed 42 --output benchmark.json
python -m ml.signatures.cli analyze --input sample.maf --genome-build GRCh38 --fasta D:/genomes/GRCh38.fa --fasta-build GRCh38 --sample-id sample_001 --output result.json
```

Use new output filenames on each run. Replace the example genome and sample paths. Keep sensitive outputs outside Git. The downloader retrieves [COSMIC signatures](https://cancer.sanger.ac.uk/signatures/) from Sanger, checks SHA256 against reference/signatures/manifest.json and validates all 96 labels and probability columns before saving. The hashes identify the files downloaded for this implementation. Existing files are verified in place. If unavailable, obtain the exact named file from the same source and place it in reference/signatures/. No fallback is used. Two integration tests skip without the GRCh38 matrix. parse_matrix accepts UTF-8 CSV or TSV bytes with a type column and unique SBS headers. Inference requires the pinned original.

## Input

Supply a local uncompressed FASTA for the declared assembly. pyfaidx reads or builds the adjacent .fai index, requiring write access for indexing. The engine checks chromosome 1 length, build declarations and individual REF sequences. Verify the FASTA provenance independently as length alone cannot establish identity. Use matching contig names with optional chr prefix. No liftover.

Use one sample per plain text file, prefiltered to somatic calls. The CLI counts listed alternate alleles without applying genotype, FILTER or somatic status rules. Split multisample callsets first.

- JSON accepts a single object, array or mutations wrapper. Supply chromosome, position (1-based), referenceAllele and alternateAllele (string, comma-separated or array). Optional genomeBuild defaults to the required CLI build. Original fields including mutationId, gene and vaf remain in the audit. VAF does not weight counts.
- VCF uses CHROM, POS, ID, REF and ALT. Use anchored alleles. Recognized reference build tags must agree.
- MAF uses Chromosome, Start_Position, Reference_Allele and Tumor_Seq_Allele2, plus Tumor_Seq_Allele1 when present. NCBI_Build supports 37, 38 and their GRCh or hg equivalents. A dash represents an empty allele. Insertions without a reference base get a bounds check only.

## Output

See ml.signatures.schemas.SCHEMA for the analysis JSON Schema. sampleId defaults to the filename stem. genomeBuild, referenceVersion, sha256 and modelVersion identify the run. audit includes accepted, rejected and nonSBS lists and their counts after allele splitting. Row numbers start at one excluding headers. Exact normalized chromosome, position, reference and alternate duplicates are rejected. Indels and multi-base variants stay in nonSBS. No indel left alignment is performed.

mutationCount sums the named sbs96 counts. Labels iterate C>A, C>G, C>T, T>A, T>C, T>G then left and right bases in ACGT order. Purine substitutions are reverse complemented. Matrix rows align by label. Each signatures entry has signatureId, attributedMutationCount (raw SciPy NNLS coefficient) and exposure (coefficient divided by their sum). Fitted totals can differ from observed counts. reconstruction contains predicted sbs96, cosineSimilarity and absolute L2 residual error. Zero input yields zero coefficients, null cosine and a warning. Review qualityWarnings and audit before interpreting results.

## Recovery evaluation

Seed 42 drives NumPy multinomial sampling at 100, 1000 and 10000 mutations. Each stratum contains 20 independent draws for each complexity of 1, 3 and 5 distinct signatures selected uniformly from SBS1, SBS2, SBS3, SBS4, SBS5, SBS7a, SBS13 and SBS18. Weights follow a symmetric Dirichlet with parameters one. All 101 signatures compete in every fit. No tuning or sample exclusion. Reserve fresh seeds for future evaluation after tuning.

samples contains truth, estimates, exposure cosine, MAE across all 101 entries including zeros, and reconstruction cosine. groups and summary aggregate these metrics and report the percentage reaching exposure cosine >= 0.90. High reconstruction cosine alone cannot establish correct identification. The benchmark needs no FASTA. Tiny artificial sequences and toy probability columns are confined to tests.

Tested with Python 3.11.9, NumPy 2.3.5, SciPy 1.17.1 and pyfaidx 0.9.4. Numerical results can vary by library version.
