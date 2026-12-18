# Public cancer cohort reference data

Use backend/scripts/import-cbio-cohort.js to prepare an explicitly selected public cBioPortal study. Generated releases are ignored by Git under generated/<dataset-id>/<version>/. Profiles, patient/sample identifiers, clinical fields, source version, coverage and file checksums remain traceable. Imports use the public reference API only, never uploaded case/profile identifiers.

Splits use SHA-256 of a fixed seed and patient group. Every sample of a patient has one split. TCGA patient identifiers use a common group namespace across imported studies. Train-only gene vocabulary and immutable split manifests support ML handoff without fitting on held-out outcomes. Small bounded subsets may have empty splits. Gene presence records observed mutations; missing variants do not establish wild type. Only recognized OS_STATUS/OS_MONTHS values yield survival outcomes; raw attributes remain available.

API documentation: https://docs.cbioportal.org/web-api-and-clients/
Only public studies are accepted. Review each study's data-access and reuse terms; the API does not grant rights to controlled TCGA data. A bounded sample import is explicitly marked as a subset, never described as the full TCGA cohort.
