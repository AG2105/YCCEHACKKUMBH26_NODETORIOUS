# Clonal presentation demo

All inputs, assay observations and evidence records in this directory are synthetic. The expected JSON snapshots were captured from the actual API and checked against simple mathematical expectations. The service does not use these snapshots to generate results.

## Start the API

Run from the repository root.

```powershell
cd ml
.\.venv\Scripts\python.exe -m uvicorn app.clonal_main:app --host 127.0.0.1 --port 8002
```

Keep that terminal running. Swagger is available at http://127.0.0.1:8002/docs.

## Show it in Postman

1. Import Clonal.postman_collection.json from this directory.
2. Keep baseUrl set to http://127.0.0.1:8002.
3. Open each request and click Send. Bodies and headers are already populated.
4. Show the response JSON and the passed Postman tests.
5. Run the complete collection to demonstrate all six checks together.

The collection uses fixed synthetic inputs, so requests can also be run individually. Each .request.json file can be pasted manually into Body > raw > JSON. Full .expected.json files show observed outputs. New simulation IDs, timestamps and floating-point rounding may differ.

| Request | Expected result | What to explain |
|---|---|---|
| 01_health | HTTP 200 | The service is running |
| 02_clonality | HTTP 200, two populations with CCF 0.9 and 0.2 | Purity and copy number change how mutation frequency is interpreted |
| 03_phylogeny | HTTP 200, clone-2 beneath clone-1; exclusive fractions 0.7 and 0.2 | Overlapping prevalence differs from disjoint population sizes |
| 04_assay_response | HTTP 200, paired treated/control ratios 0.5 and 1.0 | Supplied measurements show different relative effects on the two populations |
| 05_simulation | HTTP 200, final populations 0.7 and 0.4; total burden 1.1 | The second population grows while the first stays stable under these supplied assay rates |
| 06_missing_purity | HTTP 503, canonical error JSON | The service refuses to invent missing biological inputs |

## Explain why these are the expected values

The synthetic sample purity is 0.8, tumour and normal copy number are two, and mutation multiplicity is one. Therefore CCF = VAF * 2 / 0.8. VAF 0.36 gives CCF 0.9 and VAF 0.08 gives CCF 0.2.

The smaller population is contained within the larger population in the only feasible topology under this exact-point-estimate model. The larger population's exclusive fraction is 0.9 minus 0.2, or 0.7. The smaller population's exclusive fraction is 0.2. The remaining 0.1 is unrepresented by these populations. The 0.9 cluster is not called a trunk because the implementation's trunk-candidate threshold is 0.95.

In the invented paired assay, both untreated controls double over two days. The larger population's treated measurement stays at one, giving treated/control ratio 0.5. The smaller population still doubles, giving ratio 1.0. These are measured assay ratios, not probabilities of clinical resistance.

For this simulation, the first population's inferred net growth under the agent is zero. Its initial burden 0.7 stays 0.7. The second population doubles from 0.2 to 0.4 by day two. Total burden is therefore 1.1. This is relative burden, not a fraction constrained to one.

## Generate fresh JSON outputs

With the service running, use another terminal from ml.

```powershell
.\.venv\Scripts\python.exe scripts/demo_clonal.py --output tmp\fresh_clonal_demo
```

For an automatic verification that starts and stops its own temporary server, use a free port 8002.

```powershell
.\.venv\Scripts\python.exe scripts/demo_clonal.py --start-server --output tmp\fresh_clonal_demo
```

The script validates canonical outputs, verifies the mathematical expectations and writes the Postman collection, request JSON, actual response snapshots and verification.json. It stops only the temporary server it starts. It never modifies prediction code or downloads patient data.


## Reviewed visualizations

Import the updated collection as a new collection named Clonal research visualizations to preserve previous AI-generated previews. Send each request and use the response Visualization tab. It now renders the current JSON with explicit labels for assignment stability, conditional topology, synthetic measurements and modeled relative burden. See VISUAL_REVIEW.md for an explanation of each supplied screenshot.

The six generated Postman scripts and their 16 assertions were checked with node scripts/check_demo_visuals.cjs. HTTP results were separately verified against the actual API. These checks do not claim that the Postman desktop UI was operated automatically.
