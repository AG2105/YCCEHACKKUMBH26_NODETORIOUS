# Experimental Phase 3 predictor handoff

The `0.2.0-research` artifact is separate from frozen `panel-0.1.0.json`. It is for retrospective METABRIC Basal subtype research. The official TCGA/DepMap competition endpoint and clinical use remain unverified. Keep the existing HTTP routes and JSON contracts unchanged. This handoff proposes a Python integration only.

```python
from ml.prediction.competition_model import ARTIFACT, load, predict

model = load(
    ARTIFACT,
    expected_sha256="115e0f6b0ae08467a6ae84321f40c94ab350fc78a1f8aba0ffc93f12f7923158",
)
result = predict(
    ["TP53"],
    assay="METABRIC_173",
    artifact=model,
)
```

Pin exact artifact bytes using `artifactSHA256` in `competition_evaluation.json`. Pass an exact HGNC set of qualifying mutations after confirming the entire supported METABRIC assay, sample identity and call-report completeness. The artifact specifies the 168 approved symbols, variant-class allowlist and feature order. An empty list means a confirmed sequenced sample with zero qualifying reported calls. Leave the result unavailable when sample-level completeness or assay provenance is unknown. The Python function checks symbols and the assay identifier. It cannot authenticate clinical input or establish locus callability.

The result provides research model version, Basal probability, development threshold, predicted class and a research-only flag. The artifact embeds fold-final scaling, model parameters, calibration offset, threshold, source/graph pins, dependency versions and split fingerprints. If a network feature is selected, its label-free per-gene projections are also embedded, so online inference needs neither graph retrieval nor retraining. Loading verifies the approved SHA-256 and gives callers independent dictionaries. Do not map these keys into the canonical `PredictionResult` until Pallav reviews a proposed research artifact or adapter.
