# Current ownership

Follow [the merged team plan](../../docs/TEAM_OWNERSHIP.md). Param owns clonality, resistance and simulation. Anuj owns signature, pathway and prediction analysis. The original initialization prompt used a different assignment.

## Param

1. Implement purity and copy-number-aware CCF estimation and clustering.
2. Preserve phylogenetic ambiguity and test low-VAF subclones.
3. Develop quantitative evidence-to-rate calibration.
4. Add and validate resistance population models and therapy schedule comparisons.
5. Evaluate independently generated synthetic cases and record limitations.

See [implementation notes](PARAM_IMPLEMENTATION.md) for the current baseline and remaining work.

## Anuj

1. Complete mutation preprocessing and reference-aware catalogue generation.
2. Fit versioned COSMIC signatures and quantify reconstruction uncertainty.
3. Map STRING and Reactome identifiers and aggregate pathway signals.
4. Freeze grouped splits and the top-ten oncogene baseline.
5. Evaluate classical prediction models and optional GNN analysis.

Coordinate canonical contract changes with Pallav and affected owners. This file describes implementation ownership, without changing backend registration or shared schemas.
