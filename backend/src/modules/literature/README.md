# PubMed additional research

Open an analysis → Clinical Evidence → Additional research → Search PubMed. More tools → PubMed Literature shows the same saved report. Discovery also works when CIViC failed and does not change clinical module status or curated evidence artifacts.

Postman (authenticated with Authorization: Bearer <login token>):

- POST http://localhost:8000/api/v1/analyses/{analysisId}/literature with JSON body {}: search and save available results.
- GET http://localhost:8000/api/v1/analyses/{analysisId}/literature: read saved results without contacting NCBI; 404 before a successful search.

Optional NCBI_EMAIL and NCBI_API_KEY belong in backend/.env. No key is required. Requests share a 350ms spacing. Each report searches at most five distinct gene/protein/disease groups, with five publications per group and a 45-second deadline. Cache entries expire after one hour. Failed searches and omitted groups are explicit. An entirely failed refresh preserves the previous saved report. Partial reports may be saved and identify unavailable groups.

Queries use canonical annotations plus saved Ensembl enrichments when available, with authoritative case cancer context. Missing protein changes trigger labeled gene-level searches. NCBI receives gene/protein/cancer terms, not names, sample IDs, case IDs or mutation files. Literature lookup does not trigger extra Ensembl requests.

Metadata includes PMID, title, journal, date, authors, publication types, DOI, available structured abstract, PubMed link and supplied retraction markers. Each paper includes an extractive summary of study aims, labeled methods, findings and conclusions when available. Every excerpt links to its exact supporting abstract passage and PMID. Mutation and cancer mentions are checked separately; absent mentions are not inferred. Summaries are computed locally without an LLM API or additional data transmission. Existing saved results receive summaries on read. Search hits and relevance ranks are not sensitivity/resistance findings or graded treatment recommendations. PubMed is not a full-text service.

Official API documentation: https://www.nlm.nih.gov/dataguide/eutilities/utilities.html

The JSON report and PDF export include saved PubMed summaries plus available mutations, CIViC evidence, pathway results, cohort comparisons, execution states, and limitations. Export does not run missing analyses. PDF tables explicitly state row limits; the mutation table shows the first 100 records. PDF source links are clickable.
