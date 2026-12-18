# Research resource access control

All `/api/v1` routes require `Authorization: Bearer <token>` except health and the authentication router. `/api/health` also remains public. Google/local sign-in endpoints have per-process, per-IP limits (30 requests per 10 minutes). This is a research prototype; these controls do not establish clinical deployment readiness.

Cases store immutable `ownerId` from the verified JWT subject. Case listing filters by that subject. HTTP access to every `/cases/:caseId`, `/profiles/:profileId` and `/analyses/:analysisId` descendant resolves the authoritative parent case before routing, including uploads, evidence, reports, cancel/retry and SSE. An inaccessible or missing resource returns 404. The worker lease listing is owner-filtered. Ordinary case input schemas cannot assign or change ownership. Idempotency keys are scoped to profile IDs.

Internal model/service calls remain trusted operations for the independent worker and operator scripts; they are not an authorization API. Keep MongoDB and both Python services on a private network. Do not expose the Python ports directly to untrusted clients. Never accept model/joblib artifacts from untrusted uploads.

## Existing records

Ownerless cases are quarantined: they are excluded from authenticated listings and inaccessible by ID. They are not automatically claimed by the first login or assigned to an arbitrary account. Retain them for operator review, or delete disposable synthetic cases through an independently reviewed maintenance procedure. Any migration must establish the actual owner from trusted records and be separately audited. New ownerless cases can only arise through trusted internal calls, not the case HTTP API.

## Signing and Google identity

Startup rejects a missing or shorter-than-32-character JWT secret and invalid token lifetime before opening MongoDB. Auth services also validate configuration before creating an account. Use a cryptographically random secret, delivered through environment configuration. JWT verification requires HS256/JWT header, signature, nonempty subject, integer issued-at/expiration, nonexpired expiration, issuer `med03` and audience `med03-api`. Earlier tokens without these claims require login again. Secret rotation invalidates old tokens; token revocation and distributed session management are not implemented.

Google sign-in fails closed without `GOOGLE_CLIENT_ID`. The bounded official tokeninfo request checks audience, issuer, expiry, verified email and subject. Existing linked Google IDs must agree. No actual positive Google login was verified without a real token. `GOOGLE_CLIENT_SECRET` is unused in this ID-token verification flow. Local passwords use asynchronous scrypt with random salts and constant-time comparison.

HTTP auth errors use `UNAUTHORIZED`, `CONFLICT` and `RATE_LIMITED` in the existing HTTP error envelope. These are HTTP-only additions; the frozen analytical v1 `ErrorCode` enumeration is unchanged. Analytical producers must continue emitting canonical codes.

## SSE and privacy

Use `fetch` with a bearer header and a streaming response reader; browser EventSource cannot set this header. Reconnect using `Last-Event-ID`. Do not put JWTs in query strings. Terminate streams on logout. Access is checked before response headers; a token expiring during an already-open stream is rechecked on reconnect. Immediate revocation of open streams is not implemented.

Logs retain the existing request-ID/method/status/timing allowlist. JWTs, passwords, genomic request bodies and raw provider errors are not logged. Ensembl receives public coordinate/allele data with batch-local `variant_N` identifiers, never sample names or original mutation IDs. STRING/UniProt/Reactome/structure services receive reference gene/protein identifiers. CIViC receives gene/variant references, not case/sample identity. The canonical profile, read counts and scientific metadata go only to configured trusted Python services.

Production deployment still needs a restrictive CORS policy, TLS, private service ingress, distributed rate limiting, account lifecycle/revocation, data-retention policy, monitoring and an independent security review.
