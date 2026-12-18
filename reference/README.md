# Reference Datasets (`reference/`)

Large biological reference datasets (e.g., full STRING protein interaction files, Reactome pathway dumps, UniProt/AlphaFold caches) should **not** be committed raw to GitHub.

Instead, commit:
- Reproducible download and preprocessing scripts
- Version manifests (`manifest.json`)
- Small permitted test fixtures (under `contracts/biological/fixtures/`)

## Subdirectories
- `reference/networks/` — STRING PPI snapshots, Reactome gene-to-pathway mappings, and pathway hierarchy
- `reference/proteins/` — UniProt, RCSB PDB, and AlphaFold metadata caches
