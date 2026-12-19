# Single-project Vercel deployment

HELIXA can deploy the Vite frontend, Express API, two Python inference services,
and a queue consumer from the **repository root** as one Vercel project.
MongoDB Atlas and a private Vercel Blob store supply persistent data and uploads.
Vercel Queues supplies durable delivery; no separately hosted worker or ML server
is required for workloads that fit the configured function budgets.

## Project setup

1. Import this repository into Vercel. Leave **Root Directory** at the repository
   root, choose **Other** as the framework preset, and use the committed build,
   install and output settings in `vercel.json`. Enable Fluid Compute.
2. Connect a **private** Blob store in Storage. Supply `BLOB_READ_WRITE_TOKEN`
   for client-token generation. Public stores are not suitable for mutation uploads.
3. Set `MONGODB_URI` to a reachable Atlas database. Configure Atlas network access
   for the deployment. Use different databases for Production and Preview.
4. Set independent, unpredictable `JWT_SECRET` and `ML_SERVICE_TOKEN` values of
   at least 32 characters. Set a distinct `ANALYSIS_QUEUE_NAMESPACE` in each
   environment, using only letters, numbers and underscores, at most 48 characters.
5. Set `VERCEL_SUPPORT_LARGE_FUNCTIONS=1`. Scientific packages and genome resources
   can exceed the standard Python bundle limit. Large Functions and Queues are
   Vercel beta features; confirm they are available for the project.
6. If Deployment Protection is enabled, create a Protection Bypass for Automation
   secret and set `VERCEL_AUTOMATION_BYPASS_SECRET`. Internal Node-to-Python calls
   use it along with `ML_SERVICE_TOKEN`. Do not expose either as a `VITE_` variable.
7. Optionally configure Google login with matching `GOOGLE_CLIENT_ID` and
   `VITE_GOOGLE_CLIENT_ID`. Leave `VITE_API_BASE_URL` unset for same-origin requests.
8. Configure reference resources as described below, then deploy. The private
   queue trigger is declared in `vercel.json`; do not run `npm run worker` on Vercel.

The `.env.example` at the repository root lists deployment variables. Vercel
supplies `VERCEL`, `VERCEL_URL` and queue credentials. ML service URLs are derived
from the current deployment, so a Preview calls its own Python functions.
Do not set localhost ML URLs in Vercel. No `vercel dev` configuration is required
for the existing local `bash start.sh` workflow.

## Routes and execution

| Route | Runtime |
| --- | --- |
| `/` and application routes | Vite static frontend and SPA fallback |
| `/api/v1/*`, `/api/health` | Express Node function |
| `/internal/scientific/*` | Scientific Python function; service token required |
| `/internal/clonal/*` | Clonal Python function; service token required |
| `api/analysis-queue.js` | Private queue consumer; no public HTTP invocation |

Analysis creation, linked retries and simulation creation persist the run to
MongoDB and publish its identifier to Vercel Queues before responding. If publishing
fails, the API returns 503 and retains the queued record; submitting the same
request again dispatches that record. An idempotency key prevents duplicate
publishing. Queue messages stay pinned to the deployment that created them.
Keep older deployments and compatible references available until their runs finish.

Each queue delivery claims only that analysis using an atomic MongoDB lease,
executes one module, persists its validated artifact, and releases the lease back
to `QUEUED` if more modules remain. Redelivery advances the next module. Duplicate
deliveries cannot claim an active lease; completed runs are acknowledged without
rerunning modules. Dependencies, cancellation and existing scientific validation
remain in the original worker.

The consumer has a 300-second budget, executes one module at a time, allows one
attempt per module, and caps module execution at 180 seconds (or a lower declared
module timeout). The ML client retains its existing 120-second request timeout.
Python functions have 240-second budgets. Increase these only after measuring
the actual workload and checking the plan's duration and memory limits.

If a function is forcibly terminated, the expired lease is marked failed with
`requiresRecovery`; it is **not** silently rerun while an external computation
might still be active. Existing operator recovery tools remain applicable after
confirming the old computation has stopped. Queue redelivery detects expired
leases, but a run with no further traffic may not show this until its message is
redelivered. Messages retain for seven days; inspect persistent queued records
after a prolonged outage and resubmit if necessary.

The UI reconnects to progress streams when their bounded 25-second sessions end.
JSON results are streamed on Vercel to avoid the buffered response-size limit.
Canonical profiles above 4,000,000 bytes are marked unsupported during queued
execution to leave space for the ML request envelope under the default request
limit. This deployment does not claim support for arbitrarily large profiles,
training, GPU inference or unbounded analyses.

## Private uploads

The browser reads `/api/v1/uploads/config` and uses direct private Blob uploads on
Vercel. Authentication and a signed, owner-bound upload ticket restrict each upload
to its server-generated pathname and declared size. Inspection, normalization
and profile import submit the ticket instead of sending the file through the
function request body. The backend streams the private file into request-local
`/tmp` storage with byte limits and cleanup. Downloads never use caller-supplied
URLs. The browser reuses its upload across those operations.

Upload tokens expire after an hour; browser reuse expires after 50 minutes.
Temporary Blob uploads expire after one day using the Blob TTL feature. MongoDB
continues to hold the imported canonical profile and results. The default file
limit remains 32 MiB; decompression and record limits still apply. Inspect and
normalize still need to finish within the API function's duration budget.
Local development continues to use the existing multipart uploads.

## Scientific references

Git does not contain the genome FASTA, most reference downloads or locally trained
weights. Merely deploying the code cannot make reference-dependent modules ready.
Missing resources remain explicitly unavailable; no synthetic outputs replace them.

To bundle approved references, set `ML_RESOURCE_MANIFEST_URL` to an HTTPS JSON
manifest with entries such as:

```json
[
  {
    "path": "ml/data/reference/genome/hg38.fa",
    "url": "https://your-reference-storage.example/hg38.fa",
    "sha256": "<64 lowercase hexadecimal characters>",
    "bytes": 0
  },
  {
    "path": "ml/data/reference/genome/hg38.fa.fai",
    "url": "https://your-reference-storage.example/hg38.fa.fai",
    "sha256": "<64 lowercase hexadecimal characters>",
    "bytes": 0
  }
]
```

Replace the example URLs, checksums and zero byte sizes with the actual values.
Use an access-controlled manifest URL when needed; avoid placing secrets in Git.
The build script verifies exact sizes and SHA256 before publishing any downloaded
asset. It accepts files only beneath `ml/data/reference`, `ml/models`,
`ml/pathways/data`, `reference/signatures`, or generated drug/cohort directories.
It does not unpack archives or download references at runtime. Supply the existing
reference manifests alongside the exact files they describe. See
[reference setup](REFERENCE_DATA_SETUP.md) for required scientific versions.

A manifest may include one indexed genome assembly, the approved COSMIC matrix,
Reactome/HGNC files, STRING resources and imported drug/cohort datasets. Keep all
deployment resources together below 4 GB to leave room for dependencies in the
5 GB large-function bundle. Two complete human assemblies may exceed that budget.
The clonal function excludes genome files. Whole-genome workloads still need
runtime and memory measurement before production use. References are bundled
read-only; prepare valid indexes before deployment.

## Verify a deployment

1. Request `/api/v1/health`; expect a connected database.
2. Register/sign in, create a case, upload a small example file, inspect, normalize
   and import it. Confirm uploads are in a private store.
3. Launch an analysis. Verify queue deliveries and the stored transition from
   queued to running to a terminal state, with explicit skipped-module reasons.
4. Open a completed result, report and simulator; refresh a nested application URL.
5. Test a file over 4.5 MB to confirm direct upload, and check another user's
   ticket is rejected. Verify anonymous requests to the ML routes receive 401
   (or deployment-protection rejection).

Local checks:

```bash
npm run test:deployment
npm --prefix backend run lint
npm --prefix backend test -- tests/serverless.test.js
npm --prefix frontend run typecheck
npm --prefix frontend run test:unit
npm run build
ml/.venv/bin/python -m pytest ml/tests/test_serverless.py -q
```

The new tests exercise module handoff, duplicate delivery, ownership checks and
ML path/authentication. Actual Vercel build, Blob, Queues, Atlas connectivity,
reference availability and representative workload limits must also be verified
in the configured project.

References: [Vercel Functions limits](https://vercel.com/docs/functions/limitations),
[Queues](https://vercel.com/docs/queues),
[private Blob storage](https://vercel.com/docs/vercel-blob/private-storage),
[Python runtime](https://vercel.com/docs/functions/runtimes/python).
