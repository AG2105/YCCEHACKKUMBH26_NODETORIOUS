# Experimental pathway network integration

Use the standalone Python interface. The existing `ml.pathways.engine.analyze`, CLI and [`PathwayResult` v1](../../contracts/v1/PathwayResult.schema.json) still serve the ORA baseline. No HTTP route or canonical schema was changed.

```python
from ml.pathways.network import (
    MutationEvidence,
    NetworkParameters,
    NetworkRequest,
    analyze,
)
from ml.pathways.references import load
from ml.pathways.string_graph import load_graph

request = NetworkRequest(
    mutations=(MutationEvidence("variant-1", "BRCA2", "frameshift_variant"),),
    parameters=NetworkParameters(restart=0.35, tolerance=1e-9, max_iterations=200),
    attribution_genes=("RAD51",),
)
result = analyze(request, load(), load_graph(scope="panel", confidence=700))
```

Supply the sample's validated variants with stable mutation IDs and exact HGNC symbols. Multiple genes for one variant can be expressed as separate annotations. One gene contributes one binary indicator irrespective of mutation count. Consequences are evidence metadata. Unknown consequences, absent genes and duplicate gene–mutation pairs are handled explicitly. An optional `universe` sets the original ORA background. It leaves the graph and the full Reactome membership used for network scoring intact. The competitive ORA definition, multiple-testing behavior and exclusions are inherited from the original engine.

The result exposes `geneEvidence`, normalized `propagatedScores`, pathway `directOverlap`, `rankedGenes`, `network` scores and a separate unmodified `enrichment` block. `rank` orders nonempty Reactome pathways by excess mean, with deterministic ID tie-breaking. Attributions are computed with the adjoint of the same sparse walk. Up to ten individual sources are returned per requested target, plus the remaining source mass and convergence diagnostics. Targets default to the ten highest-scoring graph nodes and callers may explicitly request up to twenty. Off-graph seed genes keep their mass but cannot spread it. The graph audit and provenance include the scope, edge threshold, weighting, release, taxon and checksums. Results cover the entire pinned Reactome collection, including rows ineligible for ORA.

Use an explicit `graph=None` after catching `FileNotFoundError` or a known unavailable-resource condition if ORA-only fallback is desired. Keep checksum failures visible and use `graph_unavailable` to distinguish that output. Other statuses include `no_signal`, `no_connected_signal`, `not_converged` and `ok`. Rankings require converged patient/background walks and a connected seed signal. Ensure consumers preserve the graph-scope warning when showing panel data. There is no shared mutable patient state.

## Proposed contract for Pallav's review

Add a separate versioned network result artifact alongside the unchanged v1 ORA result. Agree on a new result name and schema before route registration. Include a method version, immutable graph hashes and scope, ORA universe fingerprint, restart parameters, convergence, input mapping warnings and off-graph mass. Each pathway row should include its stable Reactome ID and name, membership size, network coverage, original ORA fields when defined, direct overlap, the three explicitly named network scores, rank and selected gene-level evidence. Allow network scores/rank to be absent when the graph or signal is unavailable. Keep statistical p/q values exclusively in the ORA block. Use dedicated source-attribution fields with gene and mutation identifiers so normalized network mass is never interpreted as a mutation's functional effect. A proposed JSON structure is the Python result above. It remains experimental pending shared fixtures and Python/Node contract review.
