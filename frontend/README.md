# Helix research frontend

Responsive React/Vite application for the MED-03 research pipeline. The landing page follows the supplied HELIXA reference, with locally generated DNA artwork and illustrative portraits. Asset notes and prompts are in [`public/images/helixa/ARTWORK.md`](public/images/helixa/ARTWORK.md). React Bits source attribution and license remain in `src/components/reactbits/`.

## Run

```sh
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to the backend at http://127.0.0.1:8000. For a different backend/deployment, set `VITE_API_BASE_URL` as shown in `.env.example`. Production hosting must provide SPA history fallback and either proxy `/api` or supply that variable at build time.

Start the backend separately with MongoDB configured and a nonempty random JWT_SECRET in backend/.env. Never put JWT_SECRET in frontend environment variables. Backend data routes now require a bearer token by default outside tests. Existing Postman requests must set Authorization: Bearer <token> obtained from POST /api/v1/auth/login or /register.

## Workflow

1. Register/sign in through the real JWT auth endpoints. The JWT is kept in sessionStorage, attached to requests, restored with /auth/me, and cleared on sign out or a 401.
2. Create or open a case in the shared research workspace.
3. Upload a permitted MAF/VCF/VCF.GZ (up to 32 MiB in the UI), choosing the genome build and sample if needed. For clonal analysis, optionally add a matching copy-number CSV/TSV and sample metadata JSON containing tumour purity and mutation multiplicities. A synthetic example bundle is in [`../examples/clonal-inputs`](../examples/clonal-inputs).
4. Run the research pipeline against the saved profile through the background worker. Annotation and source-linked evidence are combined with descriptive comparison against imported public cohorts when available; there are no hardcoded live results.
5. Filter evidence, expand English findings, follow publications, review mutation outcomes, inspect provenance paths, review cohort overlap/prevalence metrics, or export available reports as JSON.
6. Backend `npm run dev` or `npm start` launches the analysis worker automatically with the API. The UI polls short status requests and loads a persisted detailed report when finished; no long browser request waits on external providers.

Displayed results are cleared when switching profiles. Queued evidence artifacts and compressed detailed report sidecars are persisted by the backend. The original synchronous profile endpoint remains available for API debugging. Reference source screens distinguish CIViC/Ensembl pipeline integration from standalone Reactome/STRING APIs. No COSMIC scores or other unregistered model outputs are invented.

The merged backend enforces case ownership, including profile, analysis and report descendants. Cohort comparisons are research-only and cannot determine whether a specimen is cancerous or benign; assay callability and panel differences are not resolved. Cases created before ownership support may require an explicit owner migration by the backend maintainer; they are not automatically exposed to all accounts. Team invitations, patient-data compliance, password reset, token revocation and refresh sessions are not implemented. Sign out clears the browser token; issued JWTs remain valid until expiry. Google auth has a backend endpoint but isn't presented as a nonfunctional UI button.

## Verification

```sh
npm run build
npm run lint
npx playwright install chromium
npm run test:e2e
```

If Chrome is installed locally, `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` uses it instead. Browser tests use synthetic network fixtures and never create records in the configured application database. They cover authentication contracts/session restore, case creation, upload, source-linked findings, partial failures, queued results, and desktop/mobile layouts. Backend tests separately verify the real auth, persistence and pipeline services with disposable databases.

React Bits has scoped lint exceptions for upstream animation/ref patterns; application code keeps the full hooks rules. Google Fonts have system font fallbacks. Motion is reduced for users requesting reduced motion.

When sharing MongoDB with teammates, set ANALYSIS_QUEUE_NAMESPACE identically in your backend and worker; use a unique namespace for incompatible workers. The frontend Run action requests independentRerun so a previous failed run is not returned through deduplication. Skipped modules display their skipReason and an actionable explanation.

## Cancer cohort integration in the current workspace

Open `/app/cohorts` for imported public reference datasets, or `/app/drugs` for drug measurements. On a profile's **Configure & launch analysis** screen, select `cohortComparison` alongside the other desired modules. Open the finished run's **Cohort Comparison** tab (`/app/analyses/:analysisId/cohorts`) to review descriptive gene overlap and prevalence. Missing reference data, failed workers and unrequested modules remain visible. The legacy `/workspace` flow also retains the cohort pipeline. The current committed 3D tumour twin remains available inside the integrated Simulator; the old digital-twin URL redirects there.

## Workspace appearance and navigation

The authenticated `/app` workspace uses the landing page's blue-and-white palette, a fixed sidebar, and simplified profile/analysis tabs. `/app/settings` presents a searchable setup hub with categories for data exploration, analysis, evidence, the tumour research lab, references, and account details. The header view finder (Cmd/Ctrl+K) searches the same navigation catalogue. UI links retain the current record context through router state; selecting a new case/profile clears an incompatible analysis context. Tools needing a record guide users to case selection or analysis history. Existing browser paths, API endpoints, authorization, and the 3D tumour/whiteboard implementation are retained.

### Simple record workflow

The sidebar always contains the same five destinations. Open **Research Cases**, choose a case, then open or import a profile. Profile screens show Overview, Mutations, and Analyses, with a single **New analysis** action. Quality, genome and protein tools are grouped under **More tools**. Analysis screens show Overview, Clinical Evidence, Simulator and Report; other views are grouped under **More tools**. The numbered Case → Profile → Analysis trail provides explicit parent links. Case metadata is expandable below the profile list. All existing browser URLs and API routes are retained.
