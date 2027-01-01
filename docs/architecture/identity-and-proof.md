# Identity And Proof

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

### Identity and authorization

#### Identity boundary and protected registration read

Cognito establishes identity; PostgreSQL checks current account activity, permissions and bidder
ownership. Staff and bidders use separate Cognito pools. Map the complete verified provider, pool
and subject tuple to a local account; do not match by email or treat subjects from different pools
as the same identity. The accepted first database slice uses a shared account and separate verified
identity mappings. Active staff have all staff privileges; bidders access their own permitted
records. Identity provisioning, linking and recovery require their own reviewed paths.

Active staff may manage staff accounts, auctions, registrations and proof, financial workflows and
associated audit history. Consequential actions and required audit commit together. Audit proof
access without recording proof contents or links, and keep audit projections appropriate to the
action. Verify active and inactive staff, bidder ownership, database privileges, context cleanup
and attributable audit through each applicable API and database interface. The staff access review
is a completed design review, not verification of every operation.

The first protected operation lets a bidder read their own auction registration. The API verifies
a Cognito access token from the configured bidder pool and allowed app client, including signature,
issuer, expiry, token use and client ID, and derives identity from verified claims and trusted
configuration. It rejects missing or invalid credentials with 401 and fails closed with a service
error when required signing keys cannot be obtained. A staff-pool token or identity token is not
valid for this bidder endpoint. Tests use synthetic signed tokens and keys through the verifier;
deployed Cognito verification is separate.

The API is trusted to verify the token and assert the identity to PostgreSQL. Transaction-local
context and RLS constrain ordinary queries to that asserted identity, but a compromised API process
or stolen SQL-capable runtime credential can assert another identity and impersonate it. This is an
accepted limitation of the first-slice trust boundary. Keep migration and administrator credentials
separate from the API; never accept request-body identity or authorization claims as proof.

The database maps identity and checks active account status and registration ownership on each
protected read. An inactive or unmapped account, an unknown registration and another bidder's
registration receive the same 404 response. A status or ownership change committed before the
read statement's snapshot applies; an already-running read can finish under its existing snapshot.
This read does not determine bidding eligibility or grant proof-document access. Return only
bidder-facing status, rejection reason, missing requirements and next action when supplied; do not
invent workflow calculations or disclose staff notes, proof contents or private document locations.

The accepted first-slice direction uses invoker queries, RLS and restricted grants with an acyclic
policy dependency: registration → active account → matching identity tuple. Runtime access is
limited to the columns needed by the query and policies; the runtime is a non-owner without
superuser or RLS-bypass authority. Owner and migration roles are separate, and the read slice grants
no protected-table writes. Inspect inherited memberships, `PUBLIC` grants, default privileges,
role switching, functions and views as well as direct grants. Forced RLS is defense in depth, not
a substitute for a restricted runtime role or trusted identity binding.

The read and its authorization checks use one statement snapshot. Establish the verified identity
with parameterized transaction-local settings on the same pooled connection and transaction as the
read, then commit or roll back before release. Missing or malformed context denies access. A
transaction-local setting restores any previous session value; it does not erase contamination.
Forbid session-scoped identity and discard a connection when cleanup cannot be confirmed. Verify
connection reuse after commit, rollback, errors, timeout and cancellation, including prior session
contamination. Do not log tokens or sensitive registration data.

After Cognito confirms logout or individual token revocation, new protected requests using affected
tokens must be denied within five minutes; an already-running request may finish. The accepted
practical default is a five-minute access-token lifetime, local validation without expiry grace
that exceeds the bound, and refresh-token revocation on logout. Offline validation can accept a
revoked token until expiry. Verify the bound, clock behavior, refresh and any managed-login browser
session against the deployed configuration. Database account suspension is a separate current-state
check. Do not claim remote revocation succeeded if it failed.

The staff client retains tokens in memory and refreshes an access token after an authentication
failure, retrying the rejected request once. Concurrent requests share a refresh and rotated
refresh tokens replace their predecessors. This is locally exercised; the actual Cognito app-client
configuration, browser flow, session duration and revocation behavior require deployed verification.

The protected read was locally verified on the working tree with synthetic data and disposable
PostgreSQL, including real verifier and pool paths, RLS and effective privilege checks, shared 404s,
snapshot ordering and connection cleanup. The [local verification record](../Verification.md#protected-registration-read)
contains commands, results and limits. Actual Cognito lifetimes, logout and refresh behavior,
deployed roles and provisioning, proxy host behavior and deployment PostgreSQL version remain
separate verification gates; local tests do not establish deployed or release acceptance.


#### Private deposit proof

The owner accepted the issue #13 proof-security direction; it is a design review, not an
implemented or verified pipeline. Proof is evidence for manual staff review, not payment or
automatic verification. Request it only when the auction requires a deposit. Preserve previous
submissions and decisions when proof is replaced. The bidder may access their own permitted
proof; active staff may review it. Every access checks current identity and authorization.

The initial candidate uses one private, encrypted, versioned S3 proof bucket per installation.
The authenticated API proxies uploads and exact-version downloads; a separately privileged scanner
process checks files, and a periodic sweep reconciles incomplete uploads and eligible orphan
versions. The API, scanner and cleanup credentials are distinct in authority, as are narrow
scanner and sweep database roles. Workers cannot approve registrations or change permissions;
review effective grants, RLS, function ownership and indirect access. No runtime role may change
bucket or key policy or assume another installation's role. The API's storage role can technically
read unscanned versions, and a compromised scanner can falsely mark a file clean; these are
explicit residual risks requiring the stated controls and review.

Before sending any proof bytes, authenticate, authorize the exact available proof and commit an
attributable access-authorization audit in the same short database transaction. Audit failure
prevents delivery. Then stream only the recorded S3 version; a missing version is an incident and
service failure, never a fallback to latest. The audit records authorization, not successful
delivery. Each new request reauthorizes and audits; use the shared 404 for absent or inaccessible
proof, reject ranges initially, and use attachment disposition, a generated filename, no-store and
nosniff. The initial five-minute maximum download duration is an engineering target; an already
authorized stream may finish within it after revocation. Do not cache or render proof inline.

Start with one JPEG, PNG or PDF up to 10 MiB per submission, subject to usability and accessibility
verification. Authorize the registration and deposit requirement before accepting bytes. Create an
opaque attempt ID, unique server-generated object key and actor/operation-scoped idempotency key.
Enforce the streaming byte limit, calculate SHA-256 server-side and bind the exact returned version
and length. A retry returns the existing attempt status and does not replace bytes; without a
predeclared trusted digest it cannot promise to detect a different unconsumed body. A different
submission uses a new attempt. Show known size and a short digest prefix privately on retry; size
alone does not prove files match. Retry-key retention and historical proof access remain open.

An attempt is pending scan, available, rejected or failed, with a terminal cancelled/deleted
outcome. Bind one exact version and digest only while the attempt remains eligible and unbound.
The scanner verifies that version, length and digest, and conditionally publishes at most one proof
and its audit in the same transaction. Duplicate or stale verdicts cannot publish a different
version. A clean published proof becomes the current submission for manual review; the previous
one remains current while replacement is processing or if it fails. Staff review locks and
rechecks the registration and selected current proof, then commits its decision, reason and audit
together. A stale review fails if replacement wins the race.

Treat proof as received only when the complete upload is durably recorded by the application
before the last open lot's effective deadline. Scanning may finish later, but the bidder remains ineligible
until the applicable staff decision. Partial uploads and client-reported time do not qualify.
Reconcile the exact transaction timestamp and races with lot extensions and closing before implementation.
Show pending status and alert staff to backlog; exceptions require a separately reviewed process.

Evaluate ClamAV with maintained signatures and independent structural validation as the initial
scanner, subject to fit, licensing and isolation checks. Bound CPU, memory, time, file structure,
dimensions and expansion; the untrusted parser/scanner has no general network access or cloud or
database credentials. Reject encrypted or partially encrypted PDFs, unsupported formats, malformed
files and unsafe limits. An ambiguous verdict, outage or crash never becomes clean. Claim work in
a short transaction and scan outside it; the final conditional transition handles duplicate work.
Do not use OCR or log proof bytes, extracted text, filenames or private links.

S3 and PostgreSQL do not share a transaction. After an uncertain upload, reconcile exact candidate
versions using server-set metadata and independently verified size and SHA-256, never ETag or latest
version. Matching candidates can be bound deterministically; conflicting or unverifiable versions
remain unavailable and alert an operator. Binding, clean publication and cleanup ineligibility
serialize on the attempt through conditional writes or a locked recheck. Before deletion, atomically
make the attempt ineligible for binding or publication and confirm no live proof or review refers
to the exact version. Coordinate bounded upload lifetime and grace period; late objects become
orphans for a later sweep. Retain submitted and historically referenced proof and audit until a
reviewed client-specific retention and legal-hold policy allows deletion. Keep orphan cleanup
disabled until its authorization, grace period and race controls are reviewed and tested.

Block public access, require TLS and installation-scoped IAM/KMS, and prohibit bucket lifecycle
deletion; the database-checked sweep is the ordinary deletion path. Protect backups, exports,
restore staging and keys as separate sensitive copies. Verify exact-version and cross-installation
permissions and restoration, including missing keys or versions. The proposed initial PostgreSQL
audit restricts ordinary runtime modification but privileged administrators or restore can alter
history; its fit with the accepted tamper-resistant audit requirement remains a release decision.
Agree client-specific residency, legal holds and retention before real data.

Monitor upload failures, scanner backlog, audit failures, missing versions, cleanup, storage and
unusual access without sensitive content. Initial engineering targets are 20-minute uploads,
60-second no-progress timeout and 99% reviewable within five minutes at an agreed peak; they are
not client promises. Measure deadline surges and proof workloads alongside bidding and closing,
with bounded resource use. Test ownership, revocation, audit-before-bytes, exact versions,
cross-installation permissions, upload/scan/cleanup races, hostile files and isolated restore using
synthetic data. These checks and actual capacity remain outstanding.


