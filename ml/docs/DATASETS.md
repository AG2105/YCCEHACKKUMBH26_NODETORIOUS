# Dataset acquisition

Use the linked provider pages to choose a version and check current access, attribution and redistribution terms before downloading. These are proposed local inputs. No release is bundled. Paths are relative to ML_DATA_DIR. Run `python scripts/download_references.py string` to print one acquisition row. Guide mode exits 2 without downloading. After access review, add --url and --sha256 for a direct public HTTPS file on the exact linked host. The script rejects credentials, query strings and redirects and preserves existing files. Use the provider portal manually for other hosts, restricted files or releases without trusted checksums.

| Dataset | Official source | Directory | Input and preprocessing | Build | Access review |
|---|---|---|---|---|---|
| COSMIC | [Signature downloads](https://cancer.sanger.ac.uk/signatures/downloads/) | reference/cosmic | Download SBS and ID matrices as TSV, check labels and normalize columns for fitting. Keep evidence exports separate. | Match assembly and opportunity model | Check registration and use terms for each product |
| STRING | [Protein links](https://string-db.org/cgi/download) | reference/string | Select human 9606 links and aliases TXT.gz, map proteins and retain combined scores | Protein release | Record attribution and release |
| Reactome | [Mapping files](https://reactome.org/download-data) | reference/reactome | Get Ensembl2Reactome TSV, filter human records and map stable IDs | Match Ensembl release | Review reuse and attribution |
| CIViC | [Releases](https://civicdb.org/releases) | reference/civic | Get evidence and variant TSV snapshots, join on IDs and retain disease, level and publication | Verify coordinate build per record | Check source publication rights |
| TCGA | [GDC](https://portal.gdc.cancer.gov/) | cohorts/tcga | Select authorized somatic MAF, clinical TSV and segments, join deidentified cases before splitting | Confirm workflow and assembly | Separate open and controlled files |
| cBioPortal | [Studies](https://www.cbioportal.org/datasets) | cohorts/cbioportal | Select study archive, inspect mutation and clinical TXT, remove TCGA duplicates | Study specific | Check each study |
| DepMap | [Data portal](https://depmap.org/portal/data_page/) | cohorts/depmap | Select matching mutation, copy number and model CSV releases, harmonize cell-line IDs | Release specific | Review per-file terms |
| GDSC | [Drug response](https://www.cancerrxgene.org/downloads) | cohorts/gdsc | Export dose-response tables to CSV, reconcile drug and cell-line identifiers and units | Phenotypes have no assembly | Check reuse terms |
| GRCh37 | [GENCODE 19](https://www.gencodegenes.org/human/release_19.html) | reference/genome/GRCh37 | Fetch matched genome FASTA, decompress and index with pysam.faidx | GRCh37 only | Preserve provider notices |
| GRCh38 | [GENCODE human](https://www.gencodegenes.org/human/) | reference/genome/GRCh38 | Choose fixed release FASTA, decompress and index with pysam.faidx | GRCh38 only | Preserve provider notices |

Record provider URL without tokens, release, assembly, retrieval date, rights, filename and SHA-256 in an ignored manifest alongside each file. Use Get-FileHash -Algorithm SHA256 or sha256sum. Compare provider checksums when supplied. Record derived hashes and transformation versions separately. Validate contig aliases and REF bases before catalogue generation. Reject build conflicts. Never mix genome builds by renaming chromosomes.

Use approved deidentified inputs only. Keep controlled data in authorized storage outside the checkout. Check for overlapping patients or cell lines across all sources before freezing evaluation groups.
