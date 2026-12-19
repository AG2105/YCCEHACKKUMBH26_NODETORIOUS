# Analysis module registry and team handoff

The orchestration registry uses the **existing ModuleResult enum**. No biological schema, artificial production result or alternate uppercase module enum was introduced. All default production handlers are unavailable. `/api/v1/analysis/modules` reports this accurately. Selecting an unavailable module is permitted so the asynchronous run can report explicit skips and partial results, not counterfeit success.

| Canonical ID | Owner | Hard dependencies | Optional dependencies | Default implementation |
|---|---|---|---|---|
| annotations | Vedansh | none | none | unavailable |
| signatures | Anuj | none | none | unavailable; reference context required |
| pathways | Anuj | annotations only when input lacks complete gene coverage | none | unavailable |
| prediction | Anuj | signatures, pathways | none | unavailable |
| explainability | Anuj | prediction | none | unavailable |
| clonalEvolution | Clonal | none | none | registered HTTP adapter; single- and multi-sample conditional inference, with explicit purity/CN or supported read-count genotype alternatives |
| resistanceForecast | Clonal | clonalEvolution | clinicalEvidence | registered; measured assays or explicit UNKNOWN rows |
| simulation | Clonal | clonalEvolution, resistanceForecast | clinicalEvidence | registered; explicit research parameters or matched assay calibration required |
| clinicalEvidence | Evidence | none | annotations | unavailable |
| knowledgeGraph | Vedansh / Evidence by agreed adapter | none | annotations, pathways, clinicalEvidence | unavailable |
| cohortComparison | Evidence | annotations when profile genes are incomplete | none | research-only gene prevalence and overlap against imported public cohorts |

Proposed separate phylogeny, biological/clinical graph, protein/literature/trial and drug-sensitivity identifiers do not all have separate canonical v1 ModuleResult output slots. They are not silently added as incompatible enums. Phylogeny belongs in ClonalResult/clonalEvolution until coordinated otherwise; graphs use KnowledgeGraph. Unsupported extra IDs/configuration are rejected. Drug sensitivity is a required resource for resistance readiness, not incorrectly equated to clinical evidence. Predictive cohort models remain unavailable; the current cohortComparison handler is descriptive only.

`resolvePlan(registry, selected, {includeOptional, hasGenes})` resolves hard dependencies, topologically sorts, detects missing IDs/cycles (including selected optional edges), and returns deterministic parallel groups. Signatures are independent of gene annotation. Existing complete gene annotations can avoid forcing enrichment before pathways. Optional dependencies expand only with includeOptional=true; if an optional module was explicitly selected, it imposes execution order but its failure does not block the consumer. Explicitly selected optional modules execute regardless of the expansion flag. Mandatory classification is metadata; the implementation conservatively reports PARTIALLY_COMPLETED whenever any resolved module fails/skips, even optional ones, rather than claiming every result succeeded.

## Registration

```js
import { ModuleRegistry } from '../src/modules/analysis/registry.js';
import { z } from 'zod';
const registry = new ModuleRegistry().register('signatures', {
  moduleVersion: 'owner-approved-model-and-data-version',
  description: 'Owner-provided signature analysis adapter',
  hardDependencies: [], optionalDependencies: [],
  parameters: z.object({}).strict(),
  timeoutMs: 120000, maxAttempts: 2, idempotent: true, weight: 1,
  readiness: ({ profile, readiness, configuration }) => {
    // Check the actual reference FASTA, catalog, eligible types/counts and model requirements.
    return { ready: false, reason: 'MISSING_REFERENCE_RESOURCE' };
  },
  handler: ownerApprovedImplementation
});
```

This is a registration example, not a supplied execution handler. Inject the same registry into analysisService for API planning and worker execution. Default API/worker entrypoints instantiate the empty production registry. Actual custom registration requires approved bootstrap code, not request-controlled executable paths. Never import `tests/helpers/analysisHarness.js` into a production bootstrap.

A handler receives `{analysisId, profileId, moduleId, attemptId, configuration, profile, dependencyArtifacts, signal, reportProgress}`. It returns a complete canonical **COMPLETED ModuleResult**, with matching analysisId/module/moduleVersion and typed data. Data with its own analysisId must match the current run. The scheduler validates and stores it; invalid output is a permanent failure. Dependency artifacts are validated ModuleResult envelopes, including original provenance. A reused dependency can retain an older analysisId; do not relabel old scientific results. Follow the result's source identity.

Profile is reconstructed once per active analysis and recursively frozen. Handlers must not mutate it; create only the small additional structures they need. Dependency artifacts are reconstructed under the output byte cap; no unlimited aggregation is provided. Registration versions must change whenever code, model, dataset, parameter semantics or dependency requirements change. Retry reuses only exact plan/module-version matches; data/resource version compatibility is the owner's registration responsibility, not guessed from output labels.

`reportProgress({percentage, stage})`: percentage null means indeterminate, otherwise finite 0..99 before completion; nondecreasing within an attempt. Stages allowed: executing, validating, waiting. Arbitrary provider messages are not persisted as public progress. Updates are throttled (250 ms or >=5 percentage-point advance); null-stage reports are also throttled. Raw data and identifiers do not belong in progress or errors. Attempt completion alone sets 100.

Transient failures must explicitly throw `ExecutionFailure(canonicalErrorCode, true)`. Raw errors and contract failures are permanent by default. Automatic retry requires idempotent=true and a declared attempt policy; side-effecting handlers are never retried automatically. AbortSignal is cooperative: observe it and stop external work where possible; the scheduler cannot guarantee external termination.

## Available interfaces inspected

Vedansh's `annotateMutationProfile` exists, but accepts a separate biological profile shape (`sampleId`, genomeBuild, mutations) and returns `VariantAnnotationResult`/annotatedMutations, not v1 AnnotationResult[] in ModuleResult. Its fallback and VEP-client behavior also need an owner-approved cancellation/readiness adapter. It remains untouched and unregistered. The offline reference network builder is a resource construction tool, not a PathwayResult execution service. Python scaffold/interfaces exist but no new HTTP adapters or models are implemented here. There is no compatible default handler for the other slots.

## Owner actions for Phase 6

- Anuj: register signatures/pathways/prediction/explainability adapters with actual feature schemas, reference versions, model prerequisites and idempotency. Signatures require reference context independently of annotation.
- Clonal: register clonalEvolution/resistanceForecast/simulation adapters with calibrated count/CN/purity requirements and real drug sensitivity inputs. Simulation outputs must remain researchOnly. Agree phylogeny slot semantics before adding identifiers.
- Vedansh: coordinate an annotation adapter between the biological contract family and canonical ModuleResult, plus knowledgeGraph/resource readiness. Preserve source versions and unsupported-reference warnings.
- Evidence: supply canonical ClinicalEvidence[] and cohort artifacts with source-specific levels and explicit cohort feature/resource requirements. Coordinate graph enrichment and new optional output schemas before expanding the enum.

Pallav owns registry bootstrap, scheduling, fencing and artifact publication. No team implementation was altered and no biological algorithm/ML HTTP client was added by Phases 3–5.

## Clinical evidence adapter

The default analysis service now uses createProductionRegistry, registering clinicalEvidence version clinical-pipeline-1. It performs missing-field annotation internally and publishes the frozen ClinicalEvidence array. See [pipeline guide](CLINICAL_PIPELINE.md). ModuleRegistry itself remains a bare registry for explicit injection and tests. Other unregistered modules still skip honestly.

the clonal service adapters are registered by createProductionRegistry. See CLONAL_INTEGRATION.md for readiness, configuration, resource provenance and real-data limits. Older unavailable-handler descriptions above describe the original rollout.

## Phase 6/7 current production state (supersedes earlier placeholder inventory)

| Canonical module | Production implementation | Runtime requirements |
|---|---|---|
| annotations | Ensembl transcript-preserving canonical adapter | Compatible coordinates/assembly; live provider or valid cache |
| signatures | Real COSMIC NNLS HTTP adapter, disabled by default | Explicit enable flag, healthy scientific service, one WGS sample, hash-verified matrix and matching indexed FASTA |
| pathways | Unit-seed weighted personalized PageRank baseline | Scientific service; bounded STRING/UniProt/Reactome network; genes or annotation prerequisite |
| prediction | Unavailable | Approved labelled cohort, task, trained model and validated features absent |
| explainability | Unavailable | Compatible trained model/attribution implementation absent |
| clonalEvolution | Clonal infer + phylogeny | Healthy clonal service, one build, positive per-sample purity, local CN and supplied or explicitly modeled multiplicities. Joint profiles need a focus sample and at least one sample with complete locus-by-sample counts. Partial samples contribute measured CCFs with null conditional support. |
| resistanceForecast | Clonal quantitative assay adapter | Completed clones; explicit drug IDs; matched quantitative observations/evidence for non-null support; otherwise UNKNOWN |
| simulation | Clonal research population dynamics | Clones/resistance, explicit disjoint fractions and full valid scenario/rate configuration |
| clinicalEvidence | Existing stored-profile CIViC pipeline | Variant context; real provider or correctly configured snapshot |
| knowledgeGraph | Canonical merge of available profile/analytical/evidence relationships | Original profile plus optional validated annotations/pathways/clones/evidence |
| cohortComparison | Research-only profile-to-cohort gene statistics | One sample, 1–250 usable gene symbols, up to 10 imported cBioPortal datasets / 20,000 reference samples, and at most 20 cancer-type groups per dataset |

Versions, dependencies, timeouts, parameter schemas and implementation flags are available from `/analysis/modules`; these flags describe installed handlers, not guaranteed resource/model readiness. Runtime slot states are authoritative. No synthetic production handlers exist. Required models/resources must not be replaced with fixed outputs to obtain green status.

The cohortComparison handler compares the uploaded profile's observed gene symbols with imported cohort records, groups reference patients by cancer type, and reports mean/median/maximum Jaccard overlap, shared-gene counts, recorded-gene counts, and per-profile-gene prevalence with Wilson 95% intervals. It deduplicates repeat samples by patient, excludes held-out patients, and reports source/version and coverage. These are descriptive statistics only: no p-values, outcome predictions, or cancerous/benign classification are produced. Without an imported compatible cohort or usable genes, the module is explicitly skipped or fails with a typed reason.
