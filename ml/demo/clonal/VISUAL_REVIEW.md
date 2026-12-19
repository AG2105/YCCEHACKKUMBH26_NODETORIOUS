# Review of the presentation screenshots

Five screenshots were supplied, showing outputs 02 through 06. Output 01 health was checked against the actual API.

| Output | Numeric result | Interpretation |
|---|---|---|
| 01 health | HTTP 200 | Confirms a running service, not biological validation |
| 02 clonality | 24 mutations at CCF 0.9, 12 at CCF 0.2 | Two overlapping mutation-defined tumour populations. Both remain UNRESOLVED before tree reconstruction |
| 03 phylogeny | clone-1 ? clone-2, exclusive fractions 0.7 and 0.2 | The only feasible topology under exact prevalences and infinite-sites assumptions. Biological ancestry remains conditional |
| 04 assay response | Ratios 0.5 and 1.0 | Treated populations are half of control and equal to control, respectively. Synthetic assay evidence supports measurements only |
| 05 simulation | clone-1 stays 0.7; clone-2 grows 0.2 ? 0.2828427 ? 0.4 | Modeled total 0.9 ? 0.9828427 ? 1.1, a 22.22% relative increase. The unrepresented 10% is excluded |
| 06 missing purity | HTTP 503 SERVICE_UNAVAILABLE | Correct missing biological-input response. The process is still running |

## Explanations to use during the presentation

- clone-1 is UNRESOLVED because CCF 0.9 is below the declared 0.95 trunk-candidate threshold. Being a conditional parent does not make it a demonstrated trunk.
- In output 02, confidence 1 means all sampled read-count perturbations stayed assigned at fixed cluster centers. It is not 100% certainty that the biology or tree is correct.
- 90% and 20% cellular prevalence may overlap because descendant cells also carry ancestral mutations. Do not add them as disjoint proportions.
- After conditional tree selection, 70% and 20% are exclusive populations. The remaining 10% of tumour cells is not represented in the simulation.
- Assay ratio 0.5 means 50% of the paired untreated control population at two days. It does not mean a 50% clinical resistance probability or that half the initial population was killed.
- Clone-1's inferred growth and treatment-effect rates cancel in this demonstration, so it stays constant. Clone-2 has no inferred treatment reduction and doubles over two days.
- Relative modeled burden can exceed one. It is an amount relative to the baseline scale, rather than a normalized population share.
- Output 06 deliberately removes tumourPurity. Null ploidy is also present, but it does not trigger this error because local total copy number is supplied.
- The right-side AI narrative in the first screenshot describes branch and exclusive-fraction values from output 03 while output 02 is selected. Use the actual current response and corrected visualizer rather than that mixed narrative.

## Applied corrections

The updated Postman collection includes a post-response pm.visualizer.set script that renders each current response directly. It distinguishes assignment stability from biological confidence, labels the tree as conditional, shows unavailable exclusive fractions explicitly, identifies synthetic assay evidence, and labels simulation values as modeled relative burden. Selected edges are displayed as parent/child relationships. Missing-input errors explicitly identify purity as the blocker.

The API warning wording was clarified without changing numerical algorithms or canonical response fields. The global CCF uncertainty envelope across mutations must not be described as a single clone's confidence interval.

Import the updated Clonal.postman_collection.json under a new collection or replace the old collection deliberately. Send requests again and open the response Visualization tab. Existing AI-generated preview tabs and text will retain their saved content.

Verification executes all six generated Postman scripts using Node's built-in assertions and checks null handling and HTML escaping. It does not claim to operate the Postman desktop UI. The HTTP demo separately validates actual service responses and mathematical expectations.
