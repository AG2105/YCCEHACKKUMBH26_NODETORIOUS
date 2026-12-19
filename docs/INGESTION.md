# Phase 1 ingestion

The stateless ingestion module accepts MAF, VCF 4.x and gzip VCF plus optional copy-number CSV/TSV. It does not persist profiles or run analysis. The reusable service does not import MongoDB or contact Python/biological services; it uses the canonical v1 contracts through Ajv. Express startup retains the existing MongoDB gate, while app/service tests run without it.

## API and handoff

Multipart fields: `file` (required mutation file), `copyNumber` (optional supplementary file), `options` (optional JSON). Only `selectedSample`, `genomeBuild`, `caseId`, `metadata` are allowed options. Metadata fields match SampleMetadata; immutable sample and assembly identities must agree with selection. Unknown biological values remain null. Use pseudonymous sample/case tokens, never patient names.

```sh
curl -X POST http://localhost:5000/api/v1/ingestion/inspect \
  -F 'file=@backend/tests/fixtures/ingestion/standard.vcf'
curl -X POST http://localhost:5000/api/v1/ingestion/normalize \
  -F 'file=@backend/tests/fixtures/ingestion/standard.vcf' \
  -F 'copyNumber=@backend/tests/fixtures/ingestion/segments.csv' \
  -F 'options={"selectedSample":"SYNTHETIC_T","genomeBuild":"GRCh38","caseId":"synthetic-case","metadata":{"tumourPurity":0.7,"cancerType":"synthetic"}}' \
  -o normalized-response.json
node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync("normalized-response.json"));if(!r.success)throw Error("Ingestion failed");fs.writeFileSync("profile.json",JSON.stringify(r.data.profile))'
```

Inspect returns detected format, SHA-256, available sample IDs/columns, original build declarations, source row count, bounded column-count diagnostics and processing options. Inspect identifies structure, not full biological validity. Normalize returns `{ profile, quality, readiness, provenance, missingColumns, warnings }` inside the standard success envelope, with X-Request-ID. Errors use the existing error envelope (400 malformed upload/options, 422 invalid input, safe bounded line-based details when all alleles fail). Diagnostic text never contains raw rows or sample identifiers. No uploaded content or sample identifiers are logged.

All four teammates can consume `profile.json` directly as MutationProfile v1 and validate it with the helpers in contracts/README.md. Anuj receives coordinates/alleles and gene annotations where supplied; Clonal must check VAF/count/CN/purity readiness; Vedansh receives source-aware coordinates for future enrichment; Evidence must check cancer type and molecular annotation coverage. The quality sidecar uses `schemaVersion: ingestion-1`; readiness is a documented map of module prerequisites, not successful analytical ModuleResults. They are documented extensions alongside the unchanged canonical profile, not additional fields inserted into a closed v1 schema.

Programmatic use from repository root:

```js
import { normalizeMutationFile, inspectMutationFile, parseCopyNumberFile,
  buildMutationProfile, generateQualityReport, evaluateModuleReadiness }
  from './backend/src/modules/ingestion/ingestion.service.js';
const result = await normalizeMutationFile({ path: '/local/synthetic.vcf', name: 'synthetic.vcf' },
  { selectedSample: 'SYNTHETIC_T', genomeBuild: 'GRCh38', caseId: 'synthetic-case' });
```

Inputs may alternatively provide a Buffer. Trusted library callers own their input paths and cleanup; HTTP callers cannot supply filesystem paths. Programmatic limits may override defaults for controlled batch workloads. Neither original filenames nor client paths determine temporary paths.

## Parsing and genomic rules

MAF: tabs, UTF-8 BOM, CRLF/LF, comments, blank lines, reordered/unknown columns. Required fields: Chromosome, Start_Position, End_Position, Reference_Allele, Tumor_Seq_Allele2, Tumor_Sample_Barcode. Optional recognized fields: Hugo_Symbol, Entrez_Gene_Id, NCBI_Build, Tumor_Seq_Allele1, t_ref_count, t_alt_count, t_depth, t_vaf, Transcript_ID, Variant_Classification, HGVSp_Short (preferred over HGVSp), FILTER. Strand/HGVSc and additional columns are tolerated but not interpreted. Absent optional columns are listed separately from per-cell missing values. Empty, dot, NA, N/A, NULL and NaN are unknown. MAF insertions/deletions using `-` are unresolved and rejected individually, never padded with invented bases. MAF allele2 equal to REF selects allele1; malformed, unsupported or invalid rows are recoverable when valid selected-sample mutations remain. Missing sample IDs cannot be assigned to the selected tumour.

VCF: the MIT-licensed [@gmod/vcf parser](https://github.com/GMOD/vcf-js) parses metadata, INFO and sample FORMAT data. Pysam was evaluated: its [htslib-backed interface](https://pysam.readthedocs.io/en/latest/api.html) is appropriate for future indexed/reference processing, but an isolated Python process would add runtime and deployment complexity to this bounded small-variant phase. No manual replacement for the VCF specification or Python ML coupling is introduced. Unsupported symbolic alleles, spanning deletions and breakends get explicit rejected-allele diagnostics. INFO is parsed but not interpreted as patient VAF or annotation. FORMAT AD must declare Number=R and contain REF plus all ALT depths; FORMAT AF must declare Number=A. DP is selected-sample Number=1 depth; no INFO AF population values are used. Local allele expansion follows the parser behavior. GT is not used to assert somatic status or filter genotype-zero alternates; records describe submitted variants and measured fractions, not inferred tumour calls.

One ALT per sample becomes one mutation; source row/allele linkage is preserved. Multiple sample IDs require explicit selection through `selectedSample` or `selectedSamples` (up to 16); no first-sample or tumour-name guessing. `selectedSamples` creates one canonical profile while retaining separate mutation observations and read counts by sample. Supply sample-specific purity and metadata through `metadataBySample`, keyed by selected sample ID. MAF rows belonging to unselected samples are excluded. Copy-number rows remain sample-specific and may cover multiple selected samples. Single-sample VCF/MAF may select automatically. Site-only VCF cannot supply a reliable sample identity and is rejected for normalization.

Assemblies: hg19/GRCh37/37 → GRCh37; hg38/GRCh38/38 → GRCh38. Missing build requires options.genomeBuild. Every selected-sample declaration and explicit option must agree; unknown declarations are rejected, including reference paths that do not unambiguously name a supported alias. No coordinate guessing or liftover. `chr` is removed; M→MT; unsupported contigs are rejected with diagnostics.

Coordinates are 1-based closed. MAF source End_Position must match the supplied reference allele span; unsupported MAF indel conventions stay unresolved. Nucleotide alleles are uppercased and parsimoniously trimmed (shared suffix then prefix while retaining anchors). SNVs, MNVs, anchored INS/DEL and supported complex nucleotide alleles are classified. Source coordinates, alleles and assembly declarations remain in the provenance sidecar. Deterministic mutation IDs hash sample, assembly, chromosome, position and normalized alleles. Different samples/ALTs do not collide. Reference-independent equivalent trimmed variants receive stable IDs; repeat-shifted indels cannot be guaranteed equivalent without reference-aware left alignment.

**Reference limitation / contract issue:** v1 describes canonical variants as left-aligned against a matching reference. Phase 1 has no reference FASTA and therefore cannot establish REF correctness or indel left alignment. Returned profiles pass v1 structural/semantic validation but must be consumed with their `REFERENCE_UNVERIFIED` warning and per-record normalization state; do not treat them as fully reference-normalized. Unanchored variants never enter the profile. Proposed future compatible approach is a separately versioned normalization-status/provenance sidecar schema; any change to closed NormalizedMutation itself requires team review. No existing v1 schema meaning or fields were silently changed.

## VAF and duplicate measurements

Calculated VAF takes precedence over reported sample VAF. Use selected-sample DP when known, otherwise sum complete AD over all alleles; for established biallelic MAF use ref+alt if both known. Never use a partial multi-allelic denominator. Negative/noninteger counts, counts exceeding known depth and reported fractions outside [0,1] are invalid. Zero is measured; zero depth yields no calculated fraction. A reported fraction may be retained if calculation is unavailable. Differences >0.05 generate a bounded warning. Every source association records calculated/reported/unavailable. No frequency is inferred from gene or classification.

Canonical identity deduplicates within the selected sample. First measurements are retained deterministically in file order; incompatible depth/VAF are flagged and never averaged. Every accepted source occurrence remains in the provenance sidecar even if deduplicated. Original source files are SHA-256 hashed over uploaded bytes (compressed and plain files have different hashes).

## Copy-number files

Required CSV/TSV header:

```text
sample_id,chromosome,start_position,end_position,total_copy_number,minor_copy_number,major_copy_number,genome_build
```

CSV uses a real quoted-field parser. Coordinates are explicitly 1-based closed; BED/zero-based and log2-ratio inputs are not accepted by this interface. Numbers are absolute copies per tumour cell; unknowns remain null, with no diploid fallback. Sample/build must agree with the selected profile; reversed or inconsistent segments fail the supplementary file rather than dropping regions silently. All overlaps (even identical) are rejected as ambiguous. Sorted per-chromosome interval lookup uses binary search; a mutation must be fully contained to receive total/minor copy numbers. Full segment provenance remains in CopyNumberSegment and sourceFiles.

## Quality, readiness and limits

`totalInputRows` counts noncomment data rows; `selectedRows` excludes other samples; `parsedRows` includes successfully parsed selected rows even when all alleles fail normalization. `acceptedRows + rejectedRows = selectedRows`. `expandedAlleles` counts attempted ALT records after parsing; `rejectedAlleles` includes unsupported alleles, with `unsupportedAlleles` a subset. `duplicateRecords` counts accepted extra occurrences; normalizedMutations counts unique retained variants. Mixed supported/unsupported ALT rows are accepted if at least one ALT survives. Distributions and availability counts operate on unique retained mutations. `profile.dataQuality` retains the Phase 0 row counters, with rich counts in the sidecar. Diagnostics are capped at 25 examples and identify lines, not raw content; counters remain complete. A successful result is bounded but never truncated. All-invalid inputs return errors with bounded diagnostics.

Readiness states INPUT_READY/BLOCKED indicate prerequisites, never downstream execution success or scientific validity. Signature fitting is blocked without reference context and validated thresholds/catalog; pathways require gene annotations and a network; clonality requires complete VAF/count/CN coverage and purity; resistance requires unavailable clonal/model/drug sensitivity outputs; genomic enrichment may be input-ready from valid coordinates; evidence mapping conservatively requires cancer type and gene/protein annotation. Each includes available/missing prerequisites, warnings and explanation.

Default limits (environment variables in backend/.env.example): 32 MiB per uploaded file, 128 MiB decompressed bytes, 100,000 source rows **and** 100,000 expanded alleles, 64 MiB serialized result, 64 KiB per text line. At most two file parts and three fields, 64 KiB each. File extension and detected content must agree; MIME is not trusted. Gzip magic and extension must agree; gzip output is bounded by zlib. Private temporary directories and generated names protect storage; cleanup runs before responses and after upload failures/disconnects. No uploaded data is retained deliberately.

The implementation uses bounded reads and in-memory arrays rather than streaming all stages. Output size is checked before sending; an oversized result is rejected completely, with instructions to split inputs. Programmatic batch limits may be raised, but no web response is silently truncated. No concurrent-request memory admission policy or crash-recovery temp janitor exists in this phase; OS/process termination cannot guarantee cleanup. Use conservative limits in shared environments. Run `npm run benchmark:ingestion` for generated synthetic files; see ../EVAL_REPORT.md for actual measured results. No external patient data or blind judge data were used.
