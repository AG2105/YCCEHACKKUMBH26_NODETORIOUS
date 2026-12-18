<!-- 4 --># Biological Data Contracts (`contracts/biological/`)

Versioned JSON schemas and synthetic test fixtures for the biological annotation, network, protein structure, and genome-browser modules.

| Contract | Producer | Consumer(s) | Fixture |
| :--- | :--- | :--- | :--- |
| `../normalized-mutation-profile.schema.json` | `ingestion` | `annotations`, `signatures`, `clonality` | `fixtures/sample-mutation-profile.fixture.json` |
| `variant-annotation.schema.json` | `annotations` | `analysis`, `clonality`, `evidence` | `fixtures/variant-annotation.fixture.json` |
| `pathway-network-handover.schema.json` | `pathways` (`string`, `reactome`) | `ml/pathways` | `fixtures/pathway-network-handover.fixture.json` |
| `protein-intelligence.schema.json` | `proteins` | `analysis` (3D Structure Explorer) | `fixtures/protein-intelligence.fixture.json` |
| `biological-knowledge-graph.schema.json` | `genomics` | `analysis` (Knowledge Graph / Cytoscape.js) | `fixtures/biological-knowledge-graph.fixture.json` |
| `genome-browser-tracks.schema.json` | `genome-browser` | `analysis` (IGV Tracks) | `fixtures/genome-browser-tracks.fixture.json` |

## Rules
- Missing biological fields must be `null`, never fabricated.
- Synthetic fixtures are strictly for unit/integration testing, never hardcoded live demo outputs.
