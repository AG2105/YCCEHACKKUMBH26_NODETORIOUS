# Clinical evidence module (Evidence)

Read-only CIViC GraphQL integration. No ML-generated drug claims or synthetic runtime fallback.

## Run independently

From `backend/` after `npm install`:

```sh
npm run evidence:lookup -- examples/evidence-request.json
```

This CLI needs no MongoDB. It prints the versioned lookup response as JSON. API keys are optional; configure `CIVIC_API_KEY` in the local environment for authenticated access. The endpoint and timeout are configurable using `.env.example`. Only gene/variant identifiers are sent to CIViC, never sample IDs or cancer context. Cancer context is evaluated locally.

## HTTP

With the normal Express server running:

```sh
curl -X POST http://localhost:5000/api/v1/evidence/lookup \
  -H 'Content-Type: application/json' \
  --data-binary @examples/evidence-request.json
curl http://localhost:5000/api/v1/evidence/contracts
```

The HTTP response uses `{success, data, requestId}`. CLI/function responses are the `data` object directly. Invalid requests return 400; entirely unavailable lookups return 503 with per-mutation status. Partially available batches return 200 and `data.status: partial`. `success` indicates a structurally processed lookup, not the existence of evidence; inspect `data.status` and each result.

Input: optional sampleId and cancerType `{name, ontologyId}` (Disease Ontology IDs only), plus 1–50 mutations with unique mutationId, gene, and proteinChange or verified civicVariantId. Optional coordinate and transcript fields are preserved as input context but not resolved by this module. Use the contract endpoint for exact supported fields; project normalized mutations to these fields at the orchestration boundary.

## Interpretation

- Gene symbols are uppercased; `p.V600E` and `p.Val600Glu` normalize to `V600E`.
- Candidate search is followed by exact canonical-name/alias matching. No substring or gene-only matching. Deprecated variants are excluded. Explicit IDs must belong to the supplied gene.
- Name matching does not establish transcript or genomic-coordinate equivalence. Protein changes should already be resolved by annotation; the response explicitly warns about this limitation.
- All ACCEPTED evidence types and assertions are retrieved, with pagination, original significance/direction/level, disease, therapy combinations, source links, and publication identifiers. Assertions retain their supporting evidence IDs.
- `match.directlyApplicable` means a single-variant, somatic record with matching disease context and no retracted source flag. It is only a context match, never a predicted benefit or recommendation. It does not mean a claim is supported: always read evidenceDirection and significance together.
- Complex profiles are retained as `complex_requires_evaluation`, even if all component mutations are present. Co-occurrence and AND/OR/NOT semantics are not inferred. Missing mutations are not treated as confirmed absence.
- Disease matching uses an exact supplied DOID first, then exact name/alias when IDs cannot be compared. No ontology hierarchy or cross-cancer inference.
- `results` contains all records and match explanations. `clinicalEvidence` is a conservative projection of context-matched evidence to the frozen shared ClinicalEvidence contract; assertions remain separate. `graph` satisfies the shared KnowledgeGraph contract. ASSOCIATED_WITH edges include context-only records and never imply sensitivity/resistance or actionable applicability.
- Missing dataset release versions remain null. Every reference bundle retains its original retrieval timestamp.

Statuses: `matched`, `context_only`, `no_matching_evidence`, `variant_not_found`, `ambiguous_variant`, `insufficient_annotation`, `provider_unavailable`, `snapshot_miss`. No evidence or snapshot coverage does not establish lack of drug activity.

## Offline reference snapshots

Export live source records (no sample identifiers), to a new file:

```sh
npm run evidence:lookup -- examples/evidence-request.json /tmp/civic-reference.json
CIVIC_OFFLINE=true CIVIC_SNAPSHOT_PATH=/tmp/civic-reference.json npm run evidence:lookup -- examples/evidence-request.json
```

The export refuses overwrites and never re-dates fallback records. Snapshots are validated before use. Offline misses are explicit `snapshot_miss`, not negative evidence. With offline mode false, snapshots are used only on provider failure. Keep large reference snapshots outside Git; export the variants needed for your research dataset ahead of stage time. Snapshot coverage is finite, so unseen variants may require live access.

The reference cache holds at most 100 lookups for one hour and deduplicates concurrent identical requests. Transport is paced below anonymous API limits, retries transient errors at most twice, rejects GraphQL partial errors, and fails explicitly on truncated/repeated pagination. All mutations currently run sequentially; large lookups can take time.

## Development and testing

`tests/fixtures/evidence.js` is synthetic and loaded by tests only. Tests cover contextual/complex matching, negative direction, retraction flags, ambiguous variants, no evidence, partial failures, cache isolation, snapshots, pagination, bounded retries, HTTP validation and the shared contracts. Use `npm test`, `npm run lint`, and `npm run validate:contracts`.

Independent function usage:

```js
import { EvidenceRepository } from './evidence.repository.js';
import { createEvidenceService } from './evidence.service.js';
const lookup = createEvidenceService(await EvidenceRepository.fromEnvironment());
const result = await lookup.lookup(request);
```

Provider query reference: https://civicdb.org/api/graphiql
API documentation: https://docs.civicdb.org/en/latest/api.html
