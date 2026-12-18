# Architecture

Node on port 8000 owns MongoDB, authentication and the client boundary. It calls the stateless FastAPI process on port 8001. No database connection or shared environment file is required.

Routes validate JSON. The analysis service collects independent stage outcomes. A future orchestrator must skip downstream stages when a required upstream result is missing. Failures have null results. Status reports filesystem candidates and engine readiness independently.

Planned computation starts with MAF or VCF normalization. Matched FASTA and SigProfilerMatrixGenerator support SBS96 and indel catalogues. Use SigProfilerAssignment with deterministic reference fitting and an NNLS check. Reserve scikit-learn NMF for exploratory discovery on training data. Use NetworkX personalized PageRank for the baseline and evaluate the optional PyTorch Geometric model separately.

Signature and pathway features feed classical prediction. Clonal reconstruction requires explicit measurements and ambiguity reporting. Simulations must distinguish hypothetical from experimentally supported parameters. No drug claim without matching evidence, disease context and source identifiers. Plotly can visualize offline evaluation. D3.js can consume trajectories in a future approved frontend change.

Run grouped patient or cell-line splits before fitting imputers, feature transformations, NMF or models. Select thresholds and hyperparameters within development folds. Freeze the evaluation manifest and compare the same held-out groups against the baseline. Record runtime and traced Python allocations separately from native memory. Include hidden signature and branch recovery, ablations, unsupported claims and failures in the root report.
