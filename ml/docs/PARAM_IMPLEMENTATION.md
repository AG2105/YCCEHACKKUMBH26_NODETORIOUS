# Param's clonal research baseline

This follows docs/TEAM_OWNERSHIP.md at the repository root. The original ML work plan assigned signatures to Param. The merged plan assigns Param clonality, resistance and simulation and assigns signatures to Anuj. The separate canonical service uses port 8002. The original scaffold remains on 8001.

Run from ml with the existing Python 3.11 environment.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.clonal_main:app --host 127.0.0.1 --port 8002
```

On Linux use .venv/bin/python. No data downloads occur at startup. Canonical JSON Schema files under ../contracts/v1 and the existing Python semantic validator validate requests and results. jsonschema and referencing are approved supporting dependencies. Shared schemas are retained. The existing backend now registers Param HTTP adapters; see ../../docs/PARAM_INTEGRATION.md.

| Route | Canonical request | Result |
|---|---|---|
| GET /health | None | ServiceHealth |
| POST /clonality/infer | ProfileAnalysisRequest | ClonalResult |
| POST /clonality/joint-report | ProfileAnalysisRequest | ClonalResult plus prevalence/interval/support report |
| POST /phylogeny/reconstruct | ClonalRequest | ClonalResult |
| POST /resistance/forecast | ResistanceRequest | ResistanceResult |
| POST /simulation/run | SimulationRequest | SimulationResult |

Errors are ServiceError with a correlated X-Request-ID. Missing biological inputs produce 503. Invalid or unsupported model inputs produce 422. Failed computations produce 500. Raw records are omitted from errors. Swagger exposes dictionary bodies, so use canonical schemas and this guide for field definitions.

## Clonality inputs and assumptions

`/clonality/infer` retains baseline single-sample clustering and dispatches multiple samples or advanced settings to joint inference. Joint inference supports 1–16 distinct samples on one build, up to 5,000 loci and at most 10,000 observations. Multi-sample requests require an explicit `focusSampleId` on the first sorted sample, positive per-sample purity and local total CN for measured variants. The joint GMM fits only sample columns with paired read counts at every represented locus. Partial columns contribute all available CCF measurements to the tree search. At least one complete sample column is required for clustering. A single advanced sample defaults its focus to itself.

Supply mutation multiplicities in the canonical extensible sample metadata object, using the following service configuration. This convention does not change the v1 schema.

```json
{"clonality":{"mutationMultiplicities":{"your-mutation-id":1},"focusSampleId":"tumour"}}
```

When no mixture is supplied, CCF = VAF * (purity * tumourCN + (1 - purity) * normalCN) / (purity * multiplicity). Autosomal normal CN is two. X/Y require explicit per-sample normal CN; `normalCopyNumbersByMutation` is keyed first by sample ID and then mutation ID to override loci such as pseudoautosomal regions. Set `inferMultiplicity` to enumerate integer multiplicities under a uniform discrete prior; subclonal copy-number mixtures use `copyNumberStates` with fractions, state CN and state multiplicity. These alternatives are visible in the report, not collapsed to a hidden point guess. Invalid or incompatible values are rejected instead of clipped.

Seeded scikit-learn Gaussian mixtures select one to five components using BIC. At least three mutations per candidate component are required by the candidate-count bound, but individual fitted clusters can be smaller. With fewer than four observations, the baseline returns one unresolved cluster. GMM fitting uses CCF point estimates. When allele counts and depth are available, Jeffreys binomial intervals quantify conditional per-mutation CCF uncertainty. Values above one remain visible. Clone confidence is 512-draw read-count assignment stability at fixed mixture centers, not phylogenetic confidence. Missing counts leave confidence null.

## Phylogeny and interpretation

A clone in this model is a cluster of mutations with similar estimated cancer cell fractions (CCFs). Its **cellular prevalence** is the fraction of tumour cells carrying that cluster’s mutations, including any descendants. Its **exclusive population fraction** is the prevalence minus the sum of the direct children’s prevalences. Exclusive fractions are disjoint, and observed populations can leave a remainder below one. A virtual root represents the entire sample.

Single-sample tree reconstruction uses seeded Jeffreys binomial VAF draws, scaled to CCF and conditioned on physical CCF in [0, 1]. Single-sample inference retains the original unbounded mutation interval diagnostic. Joint reconstruction samples the existing binomial likelihood on the 501-point physical CCF grid. Each allowed multiplicity has equal prior weight and the joint report lists its weight after integrating the likelihood over that grid. Both paths average mutation-level draws within fixed clusters and report equal-tailed 95% marginal intervals by clone and sample. Purity and supplied normal and tumour copy-number states are held fixed. A mutation-level CN measurement must agree with its covering segment, when both exist. Explicit CN mixtures supply their own state fractions and multiplicities.

The two paths search acyclic forests using the same constraints. For each sample, the search propagates feasible ranges from leaves upward. The minimum mass of disjoint children must fit within their parent’s bounds, and the virtual root limits total root mass to one. An explicit focus-sample exclusive fraction imposes an equality at that node. Search bounds are the marginal intervals widened where needed to include point estimates. They have no joint 95% coverage guarantee.

Conditional support is the share of 128 seeded, independent-read draws satisfying all constraints for a candidate in every sample. It conditions on fixed cluster membership and stated model assumptions. The values need not sum to one across candidates. Null means the inputs do not support this calculation, including exact caller-supplied exclusive fractions. Zero means none of the sampled draws fit. The existing clone confidence field continues to describe read-count assignment stability when available. Tree confidence and reconstruction confidence remain null.

The search evaluates at most 50,000 candidate parent assignments for up to seven clones and returns at most 128 feasible forests in deterministic order. The focus sample selects the scalar CCF projection for existing clients. Every sample constrains each candidate. Overlapping or tied estimates can retain several alternatives. Inferred parents and new exclusive fractions require one untruncated candidate that fits point estimates in all samples. Biological ancestry remains unvalidated.

`ClonalResult` retains its existing required fields and adds optional `phylogenyDiagnostics` with sample-specific CCFs and intervals, candidate IDs and support, point feasibility, truncation, and rejection counts. The detailed joint report retains its existing fields and includes the multiplicity weighting assumption and explicit missing observations. A sample cell with no measured members has null CCF and interval, with [0, 1] used only as its feasibility range. Partial joint measurements leave support and new exclusive fractions unavailable. Missing or incompatible read measurements in a legacy single-sample result leave its supplied point CCFs available with null tree support.

## Resistance

Without quantitative observations, the resistance route reports UNKNOWN rows with null scores. It can summarize caller-supplied paired quantitative assays with exact clone, mutation, cancer, therapy and publication context. Mismatched context yields UNSUPPORTED with null scores.

Put quantitativeResponseAssays in sample metadata. Each entry requires cloneId, drugId, durationDays, positive equal-length controlPopulations and treatedPopulations, and evidenceIds resolving to clinicalEvidence records. The records must match the sample cancerType and clone mutations, contain the drug in therapyIds, and include publicationIds and datasetVersion. Optional initialPopulation enables untreated growth-rate calibration. IDs and source data are supplied by the caller and are not independently retrieved or verified.

Score is the geometric mean paired treated/control population ratio. The 95% Student-t interval is computed on paired log ratios when replicate count exceeds one. It is not a probability of resistance or clinical effectiveness. Source levels and evidence directions are not converted into universal response scores. Narrative evidence alone cannot produce a score or rate.

## Simulation

Supply explicit disjoint initial populations through exclusivePopulationFraction. Inferred overlapping CCF clusters cannot be passed directly as population fractions.

The canonical extensible scenarioConfiguration must contain parameterProvenance set to hypothetical, netGrowthRatesPerDay keyed by every clone ID, and drugKillRatesPerDay keyed by exactly the scheduled drug IDs. Each drug map specifies a nonnegative rate for every clone. An empty schedule requires an empty drug map.

```json
{
  "parameterProvenance":"hypothetical",
  "netGrowthRatesPerDay":{"clone-a":0.02,"clone-b":0.03},
  "drugKillRatesPerDay":{"hypothetical-agent":{"clone-a":0.05,"clone-b":0.0}}
}
```

Rates use inverse days. The time axis starts at zero and strictly increases. Therapy intervals must have positive duration, stay within the horizon, and never overlap for the same agent. Different agents may overlap with explicitly additive kill rates. Exposure and exposureUnit must be null because a dose-response model is unavailable.

SciPy solve_ivp integrates log populations separately at every therapy boundary. Per-clone net rate is growth minus all active kill rates. Outputs contain absolute relative-burden trajectories and their total. For fishplots, divide each trajectory by total burden at each time. These fractions describe exclusive populations.

Optional carryingCapacity enables logistic growth with nonnegative intrinsic growth rates. Optional transitionRatesPerDay maps source clone IDs to target IDs and nonnegative rates. The directed transition graph must be acyclic. Transition flows conserve population and can populate an initially absent branch. Both mechanisms require explicit hypothetical parameters. They are not estimated from genotype.

For reproducible parameter sensitivity, add uncertainty containing draws (2 through 64), seed, and ranges. Each range contains kind (growth or kill), cloneId, optional drugId for kill, and lower/upper bounds enclosing the nominal rate. Independent uniform sampling produces final-burden scenario quantiles. These are not calibrated predictive confidence intervals. The nominal trajectory remains in the result.

Use parameterProvenance set to assay-derived to calibrate constant rates from matched paired observations. In that mode supply assayCalibration with resistanceRequest (a full canonical request) and baselineDrugId. The simulation clones and analysis must match, and resistanceResult must equal the forecast result for that assay request. Every clone needs a supported baseline assay with initialPopulation, and each scheduled clone-drug pair needs a supported assay. Caller overrides, transitions, density effects and range sampling are rejected in this mode. Net control growth is mean(log(control/initial))/duration, and therapy kill is -mean(log(treated/control))/duration. Stimulatory effects require another model and are rejected. Ex vivo rates are extrapolations, not validated in vivo forecasts.

Compare schedules using python scripts/compare_schedules.py manifest.json output.json. The manifest contains a canonical request and a schedules object mapping names to canonical therapy interval arrays. Outputs retain canonical simulations, final burden, trapezoidal burden area and fishplot-compatible fractions at a common grid. Existing output files are preserved. There is no clinical treatment winner.

Independent exponential growth remains invariant to ordering when total treatment durations are equal. Timing, logistic competition or explicitly supplied state transitions can change trajectories and schedule comparisons. No pharmacokinetic or genotype-to-resistance model is supplied, and no real clinical cohort performance is claimed.

## Evaluation

Tests create independent synthetic two-cluster CCF inputs, including a low-VAF cluster, and check label-invariant recovery. ODE trajectories are checked against analytic piecewise exponentials. Contract fixtures are used only in tests.

Generate independent synthetic read-count cases with python -m evaluation.generate_clonal_cases tmp/new_cases --seed 731 --cases 6. The directory must be new. Then run python run_eval.py clones tmp/new_cases/manifest.json. For external blinded synthetic cases, run python run_eval.py clones manifest.json. The manifest uses cases containing request filenames and mutation-to-clone truth maps. Truth is kept out of inference. The evaluation reports adjusted Rand index and permutation-matched assignment accuracy. No patient cohort benchmark or clinical validation is claimed.

## Scientific references

- [CCF adjustment background](https://discovery.ucl.ac.uk/id/eprint/10163619/2/20230111_Thesis_ArianaHuebner.pdf)
- [GMM model selection](https://scikit-learn.org/stable/auto_examples/mixture/plot_gmm_selection.html)
- [SciPy initial-value integration](https://docs.scipy.org/doc/scipy/reference/generated/scipy.integrate.solve_ivp.html)


Additional methods use [Jeffreys beta quantiles](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.beta.html) and the [phylogenetic sum rule](https://pmc.ncbi.nlm.nih.gov/articles/PMC3922638/). CIViC [evidence direction](https://docs.civicdb.org/en/latest/model/evidence/direction.html) does not itself encode resistance or sensitivity.

See [observed validation results](PARAM_VALIDATION.md).

The independent public-data audit and backend integration are documented in ../../docs/PARAM_INTEGRATION.md and ../../docs/PARAM_PUBLIC_DATA_VALIDATION.json. Raw published tables are available locally under data/validation/param after explicit download. These sources do not establish patient-clone CCF accuracy or clinically calibrated response predictions.
