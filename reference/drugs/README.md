# Drug measurement reference data

Generated datasets live in generated/<dataset-id>/<version>/ and are ignored by Git. No synthetic fixtures are served by the application. Use backend/scripts/import-drug-data.js for official GDSC1/GDSC2 fitted-response CSV/TSV/XLSX and long-form PRISM exports. Each dataset carries source/version/license URLs, per-file SHA-256 hashes, bounded rejection diagnostics, and original metric/units. Existing versions are immutable.

Official GDSC description: https://cog.sanger.ac.uk/cancerrxgene/GDSC_release8.5/GDSC_Fitted_Data_Description.pdf
PRISM source: https://depmap.org/repurposing/
DepMap terms: https://depmap.org/portal/terms/

Drug targets are source-provided annotations. GDSC LN_IC50 is retained in ln(micromolar); AUC is retained as dimensionless. PRISM imports select an explicit measurement column and unit. Missing data are not zero-filled. Invalid records are counted and rejected; source records are not averaged across cell lines, assays, metrics, drugs or data releases. Experimental values are not clinical response probabilities or clone kill-rate parameters.
