# AuctionPro Architecture

This overview describes the accepted deployment direction and links the product and technical
contracts. The Express API and database are being rebuilt, with some slices implemented and locally
verified. Some detailed contracts still contain historical examples and must be reconciled before
they are used to implement a feature.

## What AuctionPro is

AuctionPro is software for an auction business to prepare and run timed online auctions. Each
client business has its own provider-operated installation and database; AuctionPro is not a
shared marketplace. An auction can include lots from multiple sellers. Each lot has a deadline,
and eligible bidders compete to buy it. Some deadlines may be shared, staggered or extended by
accepted bids under the auction's soft-close rules.

Staff prepare and publish auctions, review bidder registrations and deposit proof, manage auction
operations, and handle outcomes and financial records. Bidders browse published auctions, register,
accept terms and submit bids. The system must answer a central question at each bid: **Can this
bidder safely and correctly participate in this auction right now?** That answer depends on current
identity, account and registration status, eligibility, winning-lot limits, price and the effective
closing time. Accepted bids and final outcomes must remain consistent under concurrent requests,
retries and worker failures; consequential decisions must be attributable and auditable.

The intended first release also includes invoicing, payment collection, external payment records,
seller settlement and operational recovery. Several of those workflows still need detailed design;
the payment collection method is undecided. See the [product vision](Product_Vision.md) and
[first-release specification](../specs/001-first-release/spec.md) for product scope.

The planned system uses separate staff and bidder web applications, an Express API, PostgreSQL and
background workers. Cognito establishes identity; PostgreSQL determines current permissions and
owns durable auction decisions. Workers carry out operations such as closing lots and sending
notifications, with email outside the business transaction. The API and database are being rebuilt:
protected registration read and auction publication have local implementations and synthetic
verification, while broader auction behavior and deployed readiness remain subject to the reviews
and evidence identified below.

## How to use this document

Start with the document map and deployment direction, then use the relevant detailed section
for the question at hand. This document describes requirements and proposed designs. [Release readiness](release-readiness.md) records broader checks. `AGENTS.md` contains the applicable
review and execution constraints.

The detailed specifications still require review and reconciliation. Record conflicts and obtain the
applicable review. SQL, queries and pseudocode illustrate the accompanying rules and require the
same review as other design details.

## Status and precedence

| Material | How to use it |
| --- | --- |
| Agreed deployment direction | The single-instance direction records the user’s agreement to the high-level topology; its detailed design and production use still require review. |
| Detailed database, engine and transaction sections | Reference specifications for their named subjects; historical material is being reconciled for the fresh implementation. Other unresolved differences and detailed decisions require human review. |
| SSE live-update direction | SSE hints, HTTP snapshots and ordered delivery checkpoints are agreed directions. On lost freshness, show stale information and disable bidding until recovered; two-second checkpoints, two-second commit-to-display and eight-second expiry are initial test targets. The detailed protocol, final bounds, implementation and verification require review. |
| SQL, queries, pseudocode and examples | Illustrations of the accompanying design, subject to correctness, implementation and deployment review. |
| Feature artifacts and linked evidence | Source for active task order and observed verification; release readiness is recorded separately. |

The document map identifies the reference section for each subject. The agreed deployment direction
supersedes the former ADR-001 topology only as described in that direction; other safeguards remain.
`AGENTS.md` supplies the project’s execution and review constraints. When requirements or detailed
sections conflict, preserve the conflict, obtain the applicable human review and record the decision
before changing the affected behavior.

## Contents and document map

| Section | Purpose | Status and review boundary |
| --- | --- | --- |
| [Single-instance deployment direction](#architecture-single-instance-client-deployment-direction) | Client topology, operations, recovery and release gates. | High-level direction agreed; infrastructure, security and operational details need review. |
| [Code architecture](#code-architecture) | Capability-oriented API and frontend organization and responsibilities. | Agreed direction; feature contracts and verification remain applicable. |
| [Bidding freshness](#bidding-freshness) and [SSE design](#sse-live-update-design) | Freshness requirements, refresh hints, snapshots and recovery. | Product direction and initial targets accepted; protocol, implementation and verification remain open. |
| [Identity and protected read](#identity-boundary-and-protected-registration-read) | Identity, ownership and the first protected read. | First slice locally verified; deployed checks remain open. |
| [Auction publication](#auction-publication) | Staff publication and public reads. | Slice locally verified; deployment and audit gates remain open. |
| [Database schema and RLS](Architecture.md#database-and-authorization-contract) | Intended schema, isolation and worker boundaries. | Proposed detailed design; governs schema and isolation subject to reconciliation and review. |
| [Native auction engine rules](Architecture.md#auction-rules-contract) | Intended product behavior and auction rules. | Intended product-rule authority; detailed rules have not been newly reviewed or reconciled. |
| [Bid placement transaction](Architecture.md#bid-transaction-contract) | Bid decision, locking, idempotency and side effects. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |
| [Lot closing transaction](Architecture.md#lot-closing-contract) | Close-worker and final outcome behavior. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |

The map describes intended authority by subject. Applicable reviews remain required for high-risk
changes. Known review questions include bid decision implementation, batch and lock scope,
live-update delivery health and the meaning of stored idempotent responses.

## Architecture components

The sections below group the architecture by component. Each identifies its review and verification
status; the [document map](#contents-and-document-map) points to the main contracts.

### Frontend

#### Staff application architecture

Accepted by the owner on 2026-12-07. The staff application owns its sign-in lifecycle in a
session module: PKCE, callback validation, in-memory access token, authenticated requests,
session expiry and managed-login sign-out. Feature screens do not handle tokens. PostgreSQL
continues to check current permissions for every protected operation. Refresh and persistence
are not introduced by this refactor; deployed logout and the accepted revocation timing remain
separate verification work.

Publication owns its typed HTTP operations, editing workflow and immediate validation guidance.
The API and database remain authoritative. Loading, write progress, conflicts and refresh failures
must be distinguishable; staff must have a choice before discarding edits. Keep the form together
until a concrete reuse or comprehension need justifies splitting it. Application assembly mounts
the selected staff application; shared chrome can move when another staff workflow needs it.

The agreed test seams are the staff session lifecycle and authenticated request, the publication
client's HTTP operations, and the observable publication editing workflow. Synthetic browser
verification complements these checks and remains separate from deployed Cognito verification.
React's [effect guidance](https://react.dev/reference/react/useEffect) informs handling of stale
results. Cognito's [PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html)
and [logout](https://docs.aws.amazon.com/cognito/latest/developerguide/logout-endpoint.html)
documentation describe the identity provider behavior; managed logout alone does not revoke tokens.

#### Bidder application architecture

The bidder application in `apps/bidder-web/` includes a public publication view at `/published`
that reads the publication HTTP interface and uses the shared public wire type. Its catalogue,
registration and bidding flows elsewhere are sample-data simulations, not connected auction
operations. The [bidder README](../apps/bidder-web/README.md) describes local use.

As connected bidder capabilities are built, organize their UI and HTTP interactions around the
user workflow and the applicable feature contract. Keep server responses authoritative for
auction state and eligibility; UI validation and presentation provide guidance rather than grant
access or decide auction outcomes. Use the separate bidder identity configuration and retain
database-backed ownership and authorization checks. Test the observable workflow and its HTTP
interaction at meaningful interfaces, with browser verification where applicable. Introduce shared
modules or further file splits when a concrete need emerges.

The [publication section](#auction-publication) records the browser verification status. This
section does not describe completed bidder authentication, registration or bidding integration.

#### Bidder frontend delivery

The owner accepted the frontend tracer delivery contract on 2026-12-02, subject to its open
security and verification gates. The disconnected public bidder preview uses synthetic data and
must identify itself as a preview on every route. Host it on CloudFront with a private S3 origin,
Block Public Access, distribution-scoped origin access control and the default HTTPS certificate.
The Canadian origin does not establish Canadian-only delivery. Keep public frontend artifacts
separate from proof and database storage. Client installations remain separately isolated.

A CloudFront Function rewrites the root and recognized application navigation routes to the app
shell. Preserve query strings; missing assets and unmatched paths return errors rather than a
successful HTML response. Review route shapes when they change and test direct navigation and
refresh. The current route handling treats parameters containing a literal dot or space as file-like.

CI produces an identifiable archive and manifest for a known revision. Deploy that same trusted
artifact, verify its digest, upload immutable hashed assets before the entry document and version
marker, and retain prior assets needed by existing sessions. Use long immutable asset caching and
short or no caching for the entry and marker. Invalidate affected paths and wait for completion.
Publication is not atomic: report interrupted publication as failed and support a rerun or
restoration of a retained known-good artifact. Verify fresh entry and marker identity and
representative assets; a marker or digest alone does not prove artifact provenance. The local
manifest binds the entry and archive without a self-referential digest. CI retains artifacts for
30 days; preserve a known-good copy separately when needed for recovery.

Separate reviewed infrastructure changes from artifact publication. The proposed publisher is
limited to the intended preview objects and distribution, and GitHub OIDC trust to the repository
and approved deployment context. Pull requests receive no deploy credentials. Review the actual
bootstrap, CloudFormation execution role, publisher grants, role-passing, boundary, trust and
GitHub environment enforcement; a repository/environment OIDC subject does not constrain branches
or establish artifact provenance. Review the privileged workflow, trusted build and artifact source,
action pinning, environment administrators and effective allow/deny behavior before automation.
The proposed IAM policies and workflow are candidates, not approved deployment permissions.

The draft publisher uses a conditional S3 lock for cooperating publishers through viewer checks.
Direct writes can bypass it; restrict and coordinate all writers. An interrupted or uncertain
operation may leave the lock: confirm no publisher is active and inspect it before deliberate
removal. Verify lock behavior and recovery in the deployed environment before relying on them.

Local tests should cover routing, synthesized policies and distribution configuration, artifact
identity, publication order and failure recovery. Deployed synthetic verification must separately
cover HTTPS, private origin, preview labeling, deep links, missing assets, served identity, repeat
publication and recovery. Preserve the artifact, evidence and resource inventory before an
explicitly authorized teardown; retained objects, distribution associations and shared bootstrap
resources need individual review. The owner deferred artifact preservation, recovery rehearsal,
scoped permission and teardown verification, and browser visual checks. The operator-led preview
was deployed, but automated delivery and release acceptance remain open. See the [hosting
record](../infrastructure/frontend/bidder-web/README.md) and [verification](Verification.md#synthetic-preview-tracer).

The future API integration hostname is `api.dreadlocksbycrochet.ca`; production use remains
undecided. Review TLS issuance and renewal, CORS, host validation, network controls and DNS
ownership before connecting it. Preserve the existing website and resolve conflicting records with
the owner. A frontend over HTTPS cannot call a plain HTTP API from the browser.

### API

#### Code architecture

Status: adopted by the owner on 2026-12-07. The protected registration read and auction
publication code use the structure described below. Other capabilities follow this direction
when implemented; their presence here does not imply they are built or verified. Feature contracts
remain authoritative. Simplicity and maintainability are the primary goals: prefer less code when
it preserves the required behavior, safety and clarity.

##### Shape and responsibilities

Keep one Express API organized by product capability, such as auctions, registrations and
bidding. Keep background workers separate for scheduled and follow-up work under the approved
deployment direction. Organize code so a maintainer can find the behavior, database interface
and tests for a capability without navigating through layers that merely pass calls along.

- API routes handle HTTP input and responses, invoke verified authentication, and call the
  relevant capability operation. Validate request shape at the edge and map outcomes clearly.
- PostgreSQL remains authoritative for auction state and transactionally enforced business
  decisions. Keep bid and close rules, their accepted state changes and required audit together
  within the reviewed transaction. Publication and other operations follow their applicable
  contracts. Do not duplicate authoritative decisions in route handlers.
- Workers use narrow permissions and reviewed database operations. Record business outcomes and
  required notification intent transactionally; send email outside the business transaction.

The [database and authorization](Architecture.md#database-and-authorization-contract), [bid](Architecture.md#bid-transaction-contract),
[closing](Architecture.md#lot-closing-contract) and [auction rules](Architecture.md#auction-rules-contract) contracts govern their respective
details. Maintain separate staff and bidder authentication, current database-backed permissions,
bidder ownership, RLS, restricted roles and transaction-local identity. Follow the applicable
review and stop conditions in [AGENTS.md](../AGENTS.md).

##### Modules and code placement

Group capability-specific routes and database calls together when separating them improves
readability. Use a small file for a small capability; split files when there is a concrete reason.
Keep shared startup, configuration, authentication and database connection handling easy to find.
Keep ordered migrations intact and make the database operations and tests for a capability
discoverable. Do not create empty capability folders in anticipation of future work.

Prefer small interfaces that hide meaningful complexity and keep related behavior and knowledge
local. Extract shared code when it removes real duplication or centralizes a safety invariant.
Do not introduce pass-through layers, generic repositories, frameworks, interfaces or alternative
database implementations without a concrete need. Name operations for what they do, such as
publishing an auction or placing a bid. Less code is valuable when it does not obscure the rules
or remove necessary safeguards.

Application assembly owns the application-wide dependency shape and passes each route module only
the dependencies it uses. Configuration parsing supplies values; runtime construction owns pools,
startup checks and cleanup. Shared authentication and protected transaction modules serve the staff and bidder routes, with
separate issuer and client configuration and the required transaction modes and connection
cleanup. Publication database calls and runtime startup checks have their own focused modules.
Extend these incrementally when doing so improves clarity and preserves their existing safeguards.

##### Implemented API structure

The current working tree contains the following modules under `apps/api/`:

| Location | Responsibility |
| --- | --- |
| `src/server.ts`, `src/config.ts`, `src/runtime.ts`, `src/app.ts` | Read configuration, construct and check runtime dependencies, assemble routes and start the server. The app validates trusted hosts. |
| `src/auth/authenticate.ts`, `src/auth/cognito.ts` | Verify access tokens and resolve issuer-specific signing keys. Staff and bidder routes share verification code with separate issuer and client settings. |
| `src/db/identity-transaction.ts` | Set verified identity for one transaction, reject contaminated connections and discard connections after errors. Registration uses a read-only transaction; staff publication uses a write transaction. |
| `src/db/runtime-checks.ts` | Check the configured database roles and protected database objects at startup. |
| `src/registrations/routes.ts`, `src/db/registration-read.ts` | Handle the protected bidder registration read and its database query. |
| `src/publication/routes.ts`, `src/publication/queries.ts` | Handle staff and public auction HTTP requests and the associated database calls. Staff writes invoke database functions; public reads use the restricted public database role. |
| `src/db/migrate.ts`, `src/migrate-cli.ts`, `migrations/` | Apply ordered schema migrations through the separate migration path. |

For a protected request, the route verifies the token using its configured identity pool, then
the database transaction asserts that verified identity locally. PostgreSQL applies the current
account and access rules. Connection cleanup prevents identity from carrying over to another
request. The public auction read instead uses a restricted database role and does not set a staff
or bidder identity. The API's database identity assertion is a trusted application interface;
access to arbitrary SQL under a runtime credential is not an identity boundary.

The refactor consolidated duplicate token verification and identity transaction handling, moved
publication queries out of the routes, and moved runtime safety checks out of startup assembly.
It retained existing database roles, policies, transaction modes and request behavior. Bid and
close operations and their workers are future capabilities, subject to their reviewed contracts.

##### Verification

Test behavior at meaningful interfaces. Use API tests for request and response behavior, real
PostgreSQL and runtime roles for permissions and transaction behavior, concurrency tests for
competing auction operations, and worker and end-to-end tests where applicable. Keep tests for
critical safeguards and use synthetic data. Favor tests that remain useful if internal code is
reorganized. Feature-specific acceptance criteria and the testing requirements in AGENTS.md
remain authoritative; implementation, local verification and release acceptance are distinct.
The [publication verification record](Verification.md#auction-publication)
reports the refactor's local checks and remaining browser and deployed verification.

##### Database capability navigation

The [publication database contract](../apps/api/db-reference/publication-contract.md) describes operations, lifecycle rules, security and tests. The [generated database reference](../apps/api/db-reference/README.md) shows the current migrated application schema; ordered migrations remain deployment history.

##### Publication HTTP contract direction

Accepted by the owner on 2026-12-07. Publication exposes distinct staff read, editable save,
public read and publish request shapes. HTTP requests are parsed from unknown input; saves are
full replacements with explicit nullable editable fields and a version precondition. Unknown and
missing fields are rejected. Staff and public queries project only intentionally exposed columns.
Wire types and field semantics are documented with the capability, and the UI constructs a save
request explicitly. HTTP and database interfaces are the agreed behavioral test seams.
PostgreSQL remains authoritative for authorization, lifecycle decisions, locking and atomic audit;
edge validation does not replace database safeguards. Coordinate client and server changes and
review compatibility before deploying to independently updated consumers.

The [publication HTTP interface](../apps/api/src/publication/README.md) records the concrete
wire shapes, validation, compatibility and test boundaries. Shared TypeScript types describe the
wire contract; HTTP tests check the actual query and serialization results.

##### Publication as a blueprint

Use the [publication HTTP interface](../apps/api/src/publication/README.md) as a blueprint for
organizing and explaining future capabilities. Keep capability-specific routes, request parsing,
database calls and documentation discoverable together when that makes the code clearer. Document
what callers need to know: operations, request and response shapes, authorization, meaningful
failures and concurrency behavior. Shared wire types describe the contract; validate incoming
network data at runtime. Link the HTTP contract to the relevant authoritative database contract
and behavioral tests.

Reuse established authentication and transaction-local identity handling. Keep authoritative
business decisions and their required state changes and audit in the applicable PostgreSQL
transaction. Test observable HTTP behavior at the HTTP interface and permissions, transaction
semantics and other database guarantees at the database interface, using the test categories the
capability requires.

Adapt the operation shapes and file structure to the feature. Publication's full-replacement save
and version precondition are publication choices, not defaults for every capability. For example,
bidding needs its own reviewed interface for acceptance, idempotency and concurrency; a read-only
feature may need less structure. Workers have separate, narrowly authorized interfaces.

#### Auction publication

An active staff member can save an incomplete draft and explicitly publish an auction; drafts are
private. Publication requires a title, future bidding start, named time zone, terms, CAD, buyer
premium and an explicit deposit requirement. An auction may be published without lots; visitors
see its published details and an empty catalogue. Catalogue, schedules, registration and bidding
are separate capabilities. Staff may edit auction details after creation, including published terms,
premium, deposit requirement and time zone, with attribution and retained terms history.

The publication transaction checks current staff activity and permissions, locks the acting account
then auction, rereads state and decision time, validates publication requirements and rejects stale
versions. Publication and attributable PostgreSQL audit commit together; runtime roles cannot
modify audit history directly. Public reads expose only published projections. The API and database
slice and staff and public screens were locally exercised with synthetic data; deployed identity,
proxy and full audit tamper resistance remain separate checks. The owner reports the browser journey
verified, but its detailed exercise record has not been supplied.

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

The protected read was locally verified on the working tree with synthetic data and disposable
PostgreSQL, including real verifier and pool paths, RLS and effective privilege checks, shared 404s,
snapshot ordering and connection cleanup. The [local verification record](Verification.md#protected-registration-read)
contains commands, results and limits. Actual Cognito lifetimes, logout and refresh behavior,
deployed roles and provisioning, proxy host behavior and deployment PostgreSQL version remain
separate verification gates; local tests do not establish deployed or release acceptance.

### Database

#### AuctionPro first-release database design

**Version 0.6 · Owner-approved direction, 2026-12-06 · Physical reviews and verification pending**

The owner approved this proposal on 2026-12-06. Approval includes its staged reviews and open
decisions. The SSE alternative and proof cutoff edge remain questions for the owner. Sale-fact
ratification, actual database privileges, lock behavior and capacity remain review or verification
gates. Approval records the design direction and does not establish implementation or release
acceptance.

AuctionPro runs timed auctions for one business per installation. Bidders register and submit
private proxy maxima. Staff review eligibility, issue invoices, record external payments and
settle with sellers. The web applications include previews. The Express API and PostgreSQL schema are being rebuilt;
the protected registration read and auction publication slices have been implemented locally.

PostgreSQL owns current authorization, business decisions and durable history. Express verifies
Cognito access tokens, sets transaction-local identity and calls narrow database operations.
Workers do external I/O after commit. The first migration candidate lets a bidder read their own
registration. Bid, close and financial SQL get separate physical
reviews. The [product spec](../specs/001-first-release/spec.md) and [architecture
contracts](Architecture.md) govern this proposal.

##### Recommendations

| Decision | Recommendation and reason |
| --- | --- |
| Account boundary | Use the shared `account` row in the first migration. Keep verified identities in `account_identity` and reference the account from registration. Later staff accounts and bidder profile data can reference the same key. This avoids a bidder-only migration and keeps suspension in one place. |
| Protected registration read | Use invoker RLS, a small read role and a fixed response projection. Review the exact columns visible under the policy and verify transaction-local context with the real pool. Add indexes for account-side identity and auction-side registration lookups. |
| Bid idempotency | Claim the bidder's idempotency key before the auction lock, **inside the same transaction** as the decision. A rollback frees the key and a commit retains the original decision, including business rejections. Replay requires current access to the stored resource. |
| Effective deadlines | Store the current deadline and extension count on the close group. Use one-member groups for individual closing so the same lookup serves both modes. Snapshot the governing deadline for a terminal lot. This makes a group extension one row update even when many lots share its deadline. |
| Sale and payment facts | Freeze hammer price, rounded buyer premium and sale subtotal at close, together with the winning and seller references. Keep the auction lock for invoice issue. Issuance owns taxes, charges and invoice total. Derive paid status from signed entries under the invoice lock for financial decisions. |
| Winning-lot limits | Store the limit on each auction registration and count leading open lots and won lots in that auction. Use the auction lock for limit checks and changes. The account lock orders global access changes. |
| Proof receipt | Propose server-observed finalize time after upload and decision locks, conditional on a committed receipt for the exact stored version and digest. Ratify the cutoff edge before implementation. |
| Live updates | Use authorized invalidations to fetch HTTP snapshots. Review removing ordered checkpoints and renewed delivery evidence as an explicit product change. The accepted freshness safeguard governs until that decision. |

The [bid transaction contract](Architecture.md#bid-transaction-contract) already proposes
request-then-auction locking and one shared deadline per group. This revision adopts those
candidates. The physical review still has to verify lock behavior, effective privileges and
capacity with the actual SQL.

##### Records and enforcement

The middle column describes schema and grant enforcement proposed for each slice. The right
column describes rules the database operation must enforce within its transaction. Review both
together before granting runtime access. [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)

| Records | Keys, constraints, RLS or grants | Database command rules |
| --- | --- | --- |
| Account and verified identity | The verified tuple is unique and references an account. Registration and staff accounts use the same account key. | Check current account activity, pool and permissions. Preserve immutable online identity bindings. Coordinate global status changes on the affected account. |
| Auction, lot, seller, terms and close group | Composite foreign keys keep group membership within its auction. The group has one effective deadline and extension count, so its open lots resolve to the same value. | Require a valid group and deadline before bidder visibility. Enforce publication, use one-member groups for individual close, reject stale schedule previews and preserve ordinary edit boundaries. |
| Registration, submission, terms and proof | One registration per bidder account and auction. Child records reference the registration. A unique attempt reference permits at most one published clean proof per attempt. | Retain each submission and attributed review. Bind the exact object version and digest. Check receipt timing and current proof, enforce limit reductions against leading plus won lots, and keep auction state unchanged when approving a registration. |
| Bid idempotency key, accepted bid and lot outcome | One request per bidder account and key. Same-auction composite references tie accepted bids to their lot and registration. A unique lot outcome prevents a duplicate terminal result. | Complete a new owned key before commit. Keep a replayable business rejection or acceptance. Enforce price, eligibility and time, select one winner and create any extension, outcome, audit and intent atomically. |
| Sale, invoice and lines | One sale per sold lot and one invoice per winner and auction. Composite references tie the winning bid and registration to that lot/auction and sale lines to the matching invoice and sale. Unique invoice sale lines prevent duplicates. Sale writes are insert-only on the closing path. | Verify the seller and winner at close and freeze the sale facts. Issue only after all lots are terminal and the reviewed invoice covers the winner's complete sale set. Freeze amounts and instructions at issue. |
| Deposit, payment and correction | Signed entry belongs to exactly one invoice or deposit account by foreign keys and a row check. Action-key uniqueness protects retries. | An application debits the held deposit and credits the matching winner invoice together. A linked reversal preserves the original entries and reverses both sides together when applicable. Check ordinary available funds under lock. |
| Settlement and allocation | Composite references bind each allocation to the sale, seller and matching buyer invoice line. A partial unique index on `lot_id WHERE active` allows one active finalized allocation per lot. | Recheck the named review, derived paid status and current commission. Freeze the statement and preserve finalization, allocation and correction history. |
| Audit and outbox | Unique `(event_id, purpose, recipient)` prevents duplicate intents for the same durable event and approved recipient key. Runtime audit writes are insert-only. | Give each logical action a stable event identity from its request or terminal transition, and commit required audit and intents in the same transaction. External delivery follows commit. |

Use exact numeric intermediates and CAD integer cents. Store accepted instants as
`timestamptz` and keep the auction's named time zone for schedule entry and display. Sample
`clock_timestamp()` once after decision locks and fresh reads. Preserve that precision through
the adapter and test the exact boundary. [PostgreSQL time types](https://www.postgresql.org/docs/current/datatype-datetime.html) ·
[Clock functions](https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT)

##### From publication to a recorded sale

**Publication and registration.** Staff publish auctions and may edit the named
time zone, versioned terms, buyer premium and deposit requirement after publication. Each visible lot needs a seller
and a valid deadline after bidding starts. Staff may add lots to a published auction before bidding
opens, with a valid deadline and group before bidder visibility. Post-opening additions require the
separately specified exception process. Record and disclose later catalogue corrections. Generate
staggered deadlines from the first deadline by positive elapsed intervals. Shared groups take
consecutive ordered lots, including a smaller final group. Reject nonexistent local times and
require staff to resolve ambiguous times. Regeneration previews include overwritten manual edits.
Confirmation against a stale schedule revision requires a new preview. [Accepted publication and catalogue rules](Architecture.md#bidding-and-outcomes)

A bidder explicitly accepts the published terms. A configured registration cutoff applies to new
submissions and resubmissions. Otherwise the last open lot's effective deadline governs. Preserve
the submitted terms, evidence and decision on each attempt. Active staff can review timely submissions afterward, record a reason and set a limit. An ordinary limit
reduction must cover the bidder's leading and won lots in that auction. Derive the count from the
current leader on open lots and committed sales for that registration while holding the auction
lock. Keep the current leader and displayed price as a projection of accepted bids. Approval
changes the registration. Lot lifecycle stays with the auction commands.
Active staff have all staff privileges, including financial actions and staff account administration.

**Private proof.** Where a deposit is required, the API proposes streaming one JPEG, PNG or PDF
of up to 10 MiB to private, encrypted, versioned installation storage. Enforce the byte cap while
streaming and compute SHA-256 over the bytes sent. Bind the byte length and digest to the exact S3
version returned by the successful upload. The scanner rehashes that version before publishing a
clean result. If a future review selects presigned upload, the proposed verification is to fetch
and hash the exact bounded version before binding it. An ordinary `HeadObject` response alone
cannot establish a full-object SHA-256. [Proof security review](Architecture.md#private-deposit-proof) · [S3 HeadObject checksum fields](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)

The proposed timeliness rule is **server-observed finalize time**. After storage confirms the
upload, a short transaction acquires the receipt locks, rereads the applicable submission window
and samples database time. The proposed rule requires the sampled time to fall strictly before
the cutoff. Bind the verified version, length, digest and sampled receipt time atomically. Only
a committed receipt can qualify, and scanning may finish after the cutoff. The owner must confirm
whether a receipt timed before the cutoff but committed just after it qualifies. An upload needs
a committed receipt to establish timeliness. Reconcile an uncertain attempt by looking for its
committed receipt first. If recovery
needs to bind an independently verified version, use the same locked finalization and timing rule
without backdating. Review the bidder-visible failure and retry outcome before implementation.

Keep the previous proof current until a clean replacement is published for manual review. Approval
creates no cash entry. Authorize the bidder's own access or active staff access, record required access audit, then stream the authorized version. Retain referenced versions and gate orphan deletion on reviewed grace periods, retention,
legal holds and reference checks.

**Bid decision.** Keep each binding private maximum and its acceptance order. The first maximum
at or above opening leads at opening price. A competing maximum must meet the next required bid
and the bidder must have room under the leading-plus-won limit. Earlier accepted maxima win ties.
A leader may raise their maximum by a positive amount without raising the displayed price by that
act alone. A valid challenger may be immediately outbid. With a CAD 10 increment, a CAD 200 maximum
against CAD 155 leads at CAD 165. Retain enough history to explain the public price without exposing
private maxima or bidder identities. The complete increment and proxy algorithm still needs review.

The extension window starts inclusively and ends at the effective deadline, exclusively. Window
and duration are positive and duration is at least the window. The candidate deadline is decision
time plus duration. Accepted self-raises and immediately outbid maxima qualify. An omitted cap is
unlimited. At the cap, bids can still succeed before expiry. An ordinary postponement lengthens an
open lot or group's deadline, records the actor and bidder-visible reason, and preserves its count.
Withdrawal ends competition on that lot and releases its leading position in the same transaction.
Suspension leaves previously accepted bids in history.

**Deadline reads and closing progress.** Resolve every open lot's deadline by joining its
group on auction and group ID. A qualifying extension or postponement updates the group row.
The terminal outcome keeps the deadline that governed that lot at its transition. Withdrawal
leaves the group deadline and extension count intact. For due selection, start with an index on
`close_group(effective_deadline, auction_id, id)` and an open-lot partial index on
`lot(auction_id, close_group_id, id)`. Use a bounded candidate batch in deadline, auction and lot
order, with a per-auction limit so a single large group leaves room for other auctions.
Recheck each lot's current group deadline after taking its auction lock. Commit each sold or
passed transition separately. Restart from due open lots after interruption. Track
oldest overdue age and last failure, and verify progress in another auction when one stays busy.
An expired group with remaining open lots is finalizing. Benchmark the join and closing backlog
with staggered and overlapping groups and historical terminal lots.

##### Financial documents and entries

The close command inserts one immutable sale per sold lot with auction, lot, seller, winning
bid and registration, currency, hammer price, exact published premium rate and rounded premium.
Use `buyer_premium_cents = round(hammer_price_cents * buyer_premium_rate)` with a fractional
exact rate, and `sale_subtotal_cents = hammer_price_cents + buyer_premium_cents`. Use a row
check for the arithmetic and restrict `INSERT` to the closing command's execution role under
RLS. Grant ordinary roles and commands neither `UPDATE` nor `DELETE` on sales and keep
references non-cascading. A completed sale remains the historical record. Separately authorized,
attributed corrections carry their own financial effects. The owner must ratify this contract
before closing and financial interfaces depend on it. [PostgreSQL numeric types and rounding](https://www.postgresql.org/docs/current/datatype-numeric.html)

After all lots are terminal, staff review the winner's complete sale set.
Keep the auction lock on issue and reread the terminal outcomes and complete sale set under it.
Only reconsider that lock after ratifying and enforcing a fixed lot set for issuance, immutable
terminal outcomes and immutable sale facts. A freeze on ordinary additions once bidding opens fits
the accepted catalogue workflow. The review must prove that permitted reactivations or other
exceptions cannot invalidate the completeness check or the issued sale set.
Keep drafts private. On issue, copy the sale inputs and rounded amounts into invoice lines and
freeze the separately described staff-entered taxes and charges, invoice total, due date,
payment and collection instructions. Invoice total is the sum of sale subtotals plus its taxes
and charges. Seller commission uses hammer price. For two sales of CAD 10.05 and 20.05, a 10%
premium gives CAD 1.01 and 2.01, and sale subtotals of CAD 11.06 and 22.06. With CAD 1.50
tax and a CAD 2.00 charge, the invoice totals CAD 36.62. Two external payments of CAD 20
produce CAD 3.38 credit. An external refund of that credit leaves the invoice fully paid.

Record actual date, entry time, actor, amount and applicable method or reference for each external
action. A signed entry belongs to exactly one invoice or deposit account. Reverse a mistaken entry
with a linked opposite entry and reason. Reverse both sides of a deposit application together.
Ordinary partial applications and returns cannot exceed recorded deposit funds. Surface no-win
deposits and overdue invoices for staff follow-up. Preserve a stable action key, payload and result
through the life of either affected account. Separately keyed recordings of the same external
transfer require finance reconciliation.

Derive an issued invoice's net paid from payments, refunds, deposit applications and linked
reversals. Compute balance as issued total minus net paid, due as the positive part of balance,
and credit as the positive part of negative balance. For an ordinary positive-total issued
invoice, fully paid means balance is zero or negative. Evaluate this after locking the invoice
when finalizing a settlement or recording a payment change. A finalized statement retains the
paid and credit facts used at its own review and finalization. Finance still needs to confirm
settlement eligibility for zero-total invoices.

A settlement draft selects sold lots for one seller and auction whose issued buyer invoices are
fully paid. A draft reserves no lots. Persist the review ID, reviewer, time, draft revision, selected
sales, paid and credit facts, commission agreement version, adjustments and tax. Finalization names
that review and compares its inputs under lock. A stale review needs a fresh staff decision.
Freeze the seller details used, ordered lines, rounded commission per lot, descriptions, tax and
adjustment directions, totals and calculation version. Staff can reproduce the statement from the
snapshot. A negative payable blocks review and finalization pending a business decision.
Record actual seller payments, returns and reasoned corrections separately. Show overpayments and
affected allocations for follow-up. The system records external money movement only.

##### Delivery and live reads

Start with registration approval. Commit one outbox intent with the decision and audit. A narrow
worker claims a bounded batch, commits the claim and sends through SES. Match completion to the
claim so a delayed worker cannot overwrite a later resolution. Retry definitely unsent attempts
with bounded backoff. An expired claim or ambiguous response needs attributable staff follow-up
because SES may already have accepted the message. Track pending age, provider acceptance and
failed or uncertain attempts. Confirm verified-recipient selection and resend permissions before
the first email slice. Reconcile external sending evidence before resuming after a restore.

###### Auction state and SSE

Commit refresh intent with relevant mutations. Authorize the SSE audience on the server, including
bidder-specific eligibility and cross-lot limit changes. Open the stream before the authoritative
HTTP snapshot and reconcile hints received during the read. Bound per-client queues, disconnect
slow clients, and test private stream access after expiry or revocation. The bid command always
checks authorization, eligibility, price, limits and deadline under the database transaction's
locks. The browser's freshness check controls when the UI enables new bids.

**Accepted behavior.** Follow the [bidding freshness contract](#bidding-freshness) for stale
state, recovery, delivery evidence and initial timing targets. An authorized bidder can recover an
already-submitted decision even when new bidding is disabled.

**Simpler candidate for owner decision.** Send an authorized invalidation with the aggregate type,
ID and a matching snapshot version or token. Fetch the authorized HTTP snapshot on a new or
unmatched hint, coalesce duplicates, and guard against responses from superseded requests. If a hint
arrives during a snapshot and the response cannot be shown to cover it, fetch again. On reconnect,
accept `Last-Event-ID` as an opaque resume hint and fetch a fresh snapshot after resubscribing.
Refetch on detected gaps, restart, queue overflow or browser resume. Keep the affected view stale
and new bid controls disabled during a detected interruption until the stream and snapshot recover.
This design needs neither an ordered replay log nor periodic client polling. [WHATWG SSE reconnect and event IDs](https://html.spec.whatwg.org/multipage/server-sent-events.html#server-sent-events)

This candidate drops ordered checkpoints and renewed delivery evidence as a condition for enabling
new bids. A silently stalled dispatcher could leave a stale price or deadline on screen while the
connection remains open. Event IDs and snapshot tokens alone cannot detect an unseen update or
show that dispatch has caught up. Ask the owner whether that UX trade-off is acceptable or bounded
delivery evidence is still required. Keep two seconds from commit to display as the test target for
the snapshot path. Revisit what detection and recovery bounds would replace the separate two-second
checkpoint and eight-second evidence-expiry targets if the owner changes the contract.

##### Transaction and lock order

Use Read Committed. Acquire the required account locks in ascending immutable account ID,
using `FOR SHARE` for a protected action and `FOR NO KEY UPDATE` for account or role changes.
Acquire the strongest required account mode at the outset. Check current access after the locks. Finance uses `FOR NO KEY UPDATE`
for draft, invoice, deposit and allocation coordination on stable keys. Auction writers then take `FOR NO KEY UPDATE` on one auction and reread in subsequent statements.
For multiple auction children, order writes by group, lot, registration, proof attempt and proof,
then by immutable ID within each type. Keep ordinary keys immutable and foreign keys
non-cascading. Sample decision time after the locks and fresh state reads, before the related
writes. Keep lock-taking calls out of read policies. The protected-read slice uses a statement
snapshot without taking account decision locks. [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) ·
[Bid transaction contract](Architecture.md#bid-transaction-contract)

Reserve PostgreSQL write functions for commands whose multi-row invariants need a single restricted
database entry point, such as bid submission, lot close, invoice issue and settlement finalization.
Use ordinary parameterized SQL for reads and routine operations such as claiming outbox work, in
explicit transactions where needed and within the reviewed grants and RLS. Each writer review
must identify the invariant the function protects and the direct writes it prevents.

Use separate statements for lock acquisition and fresh decision reads inside write functions.
Mark them `VOLATILE`. Where callers need execute-only access, use a non-login
function owner with only the required grants and RLS policies. Pin the function search path to
trusted schemas with `pg_temp` last and revoke default `PUBLIC` execution in the creation
transaction. [PostgreSQL function snapshots](https://www.postgresql.org/docs/current/xfunc-volatility.html) ·
[PostgreSQL function privileges](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY)

| Operation | Lock or wait order and boundary |
| --- | --- |
| Bid and self-raise | Account → bidder/request unique-index claim → auction → affected group and lot → accepted bid, completed request, audit and intent. The claim can wait on the first transaction before acquiring any auction lock. A replay reads the committed result after the claim wait, with current account and resource access checks and a separate authoritative snapshot. |
| Close one lot | Auction → due lot → terminal outcome and sale as applicable → audit and intent. Candidate selection takes no decision lock. On a short auction-lock timeout roll back that attempt and continue with candidates from other auctions. Recheck the deadline and terminal state on retry. |
| Publication, schedule edits, withdrawal and registration review or limit changes | Acting account → auction → relevant children in the order above → audit and intent. A registration review reads the bidder's current auction-specific facts under the auction lock. Global bidder activity remains independently enforced on bids. |
| Account suspension | Actor and target accounts in ascending ID order, with the stronger mode for the target, then audit. This path ends without acquiring auction locks. |
| Proof attempt, receipt, scan and manual review | Initial attempt creation locks the actor, enforces a unique upload action and checks ownership under RLS. It binds no receipt or eligibility. After transfer, receipt uses actor → auction → registration → attempt. A clean publication uses auction → registration → attempt → proof, with a narrow worker interface and a version/state recheck. Staff review uses actor → auction → registration → attempt → proof. Cleanup that only marks an unreferenced attempt ineligible locks just that attempt and commits before object deletion. Any cleanup that needs to change registration state must enter through the auction path. |
| Outbox claim and completion | Claim a bounded batch of ready intent rows with `FOR UPDATE SKIP LOCKED`, persist the claim token and commit. Completion or staff resolution uses a fresh transaction on the intent row, rechecks the claim, and writes any required audit. A staff resolution checks and locks its acting account first. Dispatch reads committed business references and acquires no auction or invoice decision locks. |
| Invoice review and issue | Acting account → auction → invoice/draft, if present. Read terminal outcomes and immutable sales, verify the reviewed set, then write issue snapshot, audit and intent. A subsequent payment path takes no auction lock. |
| Invoice payment, refund or correction | Acting account → invoice → signed entries and, where due is restored, follow-up rows referencing the invoice and committed allocation. A correction across invoices uses the two linked actions defined by the finance review. Follow-up resolution locks the invoice first and resolves settlement visibility through the allocation. |
| Deposit application and its paired reversal | Acting account → invoice → deposit → paired entries and any required follow-up under the invoice lock. A deposit-only receipt, return or reversal takes the acting account and deposit locks. |
| Settlement review, rate updates and finalization | Acting account → settlement draft for draft operations. Finalization continues to the commission pointer (`FOR SHARE`) → affected invoices in ascending ID order → selected lots in ascending ID order while lot locks are required → allocation writes and their unique-index checks in ascending lot ID order. A rate change takes a conflicting lock on the pointer before changing the version. For allocation corrections, take any required statement/draft locks and then the invoice locks. Seller payment recording takes the acting account and its statement lock. |

The recommended settlement path omits explicit lot locks once sale-fact immutability is ratified
and enforced and the actual lock graph is verified. Competing allocations use the partial unique
index on `lot_id WHERE active`. Keep the planned non-key update of the active flag so the prior
allocation can remain in history. A refund that commits first can leave the invoice unpaid and
block finalization. A refund that commits after finalization records follow-up when the invoice
again has money due. It references the invoice
and existing allocation, with no direct foreign key to the draft or statement. Confirm the
actual allocation key, update mode and any correction edge before implementing this path.
[Invoice and payment review](Architecture.md#invoicing-and-external-payment-records) ·
[Settlement review](Architecture.md#seller-settlement)

###### Implicit waits to verify in the writer reviews

The early bid claim can reference the already-locked bidder account. Store
the requested lot as scalar comparison data at claim time. Bind actual lot, registration and
accepted-bid references on completion under the auction lock. An accepted-bid insert follows
the existing account, auction, lot and registration keys. The decision references that accepted
bid only after its insert. Close and audit may also reference immutable account and auction keys.
Their foreign-key key-share checks are compatible with `FOR SHARE` and `FOR NO KEY UPDATE`.
In finance, invoice-line and allocation inserts check referenced sales and invoice keys.
The refund follow-up's allocation key-share check must coexist with an allocation's non-key
active-flag update while finalization or correction waits for the invoice. Use non-key updates on
the allocation and stable referenced keys. Prove the full wait path with actual FKs, triggers,
indexes and update statements, including the partial unique check. Trace uniqueness for all
command request keys. Keep a financial action's key scoped to its locked parent so another use
of that key queues at the same parent. Review every actual edge, including audit references, role
policies, cascades and any deferred checks, before authorizing that writer.
[PostgreSQL uniqueness checks](https://www.postgresql.org/docs/current/index-unique-checks.html) ·
[PostgreSQL foreign-key lock implementation](https://github.com/postgres/postgres/blob/REL_16_STABLE/src/backend/utils/adt/ri_triggers.c)

###### Bid idempotency-key table and replay

1. Authenticate and lock the active account. Scope the key to that bidder throughout the
   installation. Claim `(bidder_account_id, request_key)` with
   `INSERT ... ON CONFLICT (bidder_account_id, request_key) DO NOTHING RETURNING ...`. Store the
   canonical lot ID and maximum in CAD cents. Keep this claim and the decision in one transaction.
2. A returned row owns the attempt. Take the auction lock, check current resource access and
   eligibility, reread the decision facts and sample time. A missing or inaccessible resource
   gets the ordinary denial and rolls back the claim. For an authorized new request, store the
   complete original business decision, including a rejection such as a late or below-minimum
   bid. Acceptance also writes the bid, leader and price, any extension and required audit and
   intent. Expose one database command for the whole operation and no direct claim DML. Every
   successful commit through that command completes the owned claim. An error rolls the claim
   and effects back together.
3. Zero returned rows takes the replay path. A **subsequent** Read Committed statement reads
   the committed request and checks present access to its original resource before comparing
   the supplied payload. A matching retry returns the original decision, a changed payload
   conflicts, and denied access reveals neither. Auction eligibility loss alone leaves an
   active bidder's read access to their own retained decision intact. A replay with current
   access can obtain a separate fresh lot snapshot. Replay takes no auction decision lock.
4. A rolled-back first attempt lets a waiting insert become the owner. A lost commit
   acknowledgement or exhausted wait budget leaves the outcome unresolved to the caller.
   Retry with the same key within the request policy. Use transaction-local lock timeouts
   inside an overall deadline and roll back before replying on a timeout. Retain committed
   decisions and comparison data without expiry.

A same-key retry can still wait while the winning request waits for an auction. A bidder
holding a shared account lock can also delay suspension. Measure both waits alongside bid
latency and close progress. This order avoids holding a second auction during key contention.
[Read Committed and ON CONFLICT](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) ·
[Accepted replay access rules](Architecture.md#bid-replay-access---2026-12-03)

##### Recovery and reconciliation

Each installation needs a PostgreSQL base backup and an unbroken archive of write-ahead log
(Architecture.md#transaction-schema-locks-and-privileges) segments through the selected recovery point. Keep exact backup object versions and hashes
in a catalogue protected from the backup writer. Restore with separate credentials in isolation.
An archive interval alone cannot bound loss. Compare acknowledged synthetic commits with restored
rows, and measure replay, dependency recovery and technical checks in a timed replacement rehearsal.
Include key availability, access to historical proof versions and the ability to fence all old
writers. The operator and client must agree retention, support coverage and authority to resume.
[PostgreSQL continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html)



1. Fence the old API and workers. Record the incident, recovery point and suspected loss window.
2. Restore the database and verify access, audit and exact proof versions and keys. Append-only
   runtime grants do not protect history from privileged administrators or restore gaps.
3. Reconcile bids, sales, invoices, external payments, settlements and sent-message claims.
   Hold ambiguous email for follow-up. Never silently recreate bids or assume a missing send
   record means the message was unsent.
4. Keep affected work suspended where an outcome is uncertain. Record the authorized client's
   resumption or exception decision before restarting affected work. The accepted targets of
   15 minutes of committed data loss and four hours to technical restoration require a rehearsal.

##### First physical slice — protected registration read

Build this slice on the shared account boundary. Seed bidder accounts, verified identity
mappings and registrations with synthetic fixtures. Future staff accounts and bidder
profiles can reference the account ID. Cognito staff and bidder pools stay separate. Real
provisioning, identity linking and recovery remain separate design work.
[Accepted first-slice decisions](Architecture.md#identity-boundary-and-protected-registration-read)

###### Candidate tables and keys

Run this candidate table DDL as the schema owner in a disposable database for review. The
migration login and runtime login are provisioned separately.

```sql
CREATE SCHEMA auction_app;

CREATE TABLE auction_app.account (
  id uuid PRIMARY KEY,
  is_active boolean NOT NULL
);

CREATE TABLE auction_app.account_identity (
  provider text COLLATE "C" NOT NULL CHECK (provider = 'cognito'),
  pool text COLLATE "C" NOT NULL CHECK (pool ~ '[^[:space:]]'),
  subject text COLLATE "C" NOT NULL CHECK (subject ~ '[^[:space:]]'),
  account_id uuid NOT NULL REFERENCES auction_app.account(Architecture.md#transaction-schema-locks-and-privileges),
  PRIMARY KEY (provider, pool, subject)
);

CREATE INDEX account_identity_account_id_idx ON auction_app.account_identity (Architecture.md#transaction-schema-locks-and-privileges);

CREATE TABLE auction_app.auction (
  id uuid PRIMARY KEY
);

CREATE TABLE auction_app.registration (
  id uuid PRIMARY KEY,
  bidder_account_id uuid NOT NULL REFERENCES auction_app.account(Architecture.md#transaction-schema-locks-and-privileges),
  auction_id uuid NOT NULL REFERENCES auction_app.auction(Architecture.md#transaction-schema-locks-and-privileges),
  review_status text NOT NULL CHECK (review_status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  missing_requirements text[],
  next_action text,
  UNIQUE (bidder_account_id, auction_id),
  CHECK (
    CASE WHEN review_status = 'rejected'
      THEN rejection_reason IS NOT NULL AND rejection_reason ~ '[^[:space:]]'
      ELSE rejection_reason IS NULL
    END
  )
);

CREATE INDEX registration_auction_id_idx ON auction_app.registration (Architecture.md#transaction-schema-locks-and-privileges);
```

The identity primary key supports exact tuple lookup. The separate `account_id` index supports
reverse lookups from the account and referential checks on the account side. The `auction_id`
index supports the later auction-side registration queue and referential checks. The unique
bidder/auction index starts with bidder account ID. [PostgreSQL foreign-key and index guidance](https://www.postgresql.org/docs/18/ddl-constraints.html#DDL-CONSTRAINTS-FK) · [Multicolumn indexes](https://www.postgresql.org/docs/18/indexes-multicolumn.html)

Use stable UUIDs and non-cascading foreign keys. Each synthetic bidder fixture has one tuple from
the configured bidder pool. Store the verified issuer as `pool`. The auction fixture supplies the
referenced auction. Later auction slices add lifecycle and catalogue fields. The owner foreign
key requires an existing account. Fixture provisioning and future registration commands enforce
the bidder-pool boundary. Registration resubmission
continues to use the same ID, with history introduced in its own slice. The optional response
fields are supplied by fixtures.

###### Database interface

A non-login owner owns the schema and tables. A separate migration login assumes it for
controlled DDL. Use a dedicated `bidder_read` runtime login with schema usage, the explicit
column grants below and no table-wide grants. Keep it outside protected-table ownership,
superuser and `BYPASSRLS` authority, including through role membership or indirect execution.
Review `PUBLIC`, schema creation, view and function paths. Use a separate test-only fixture
identity with explicit policies and grants for inserts and suspension in a disposable database.
[PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) ·
[PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html)

```sql
ALTER TABLE auction_app.account_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account_identity FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA auction_app TO bidder_read;
GRANT SELECT (provider, pool, subject, account_id)
  ON auction_app.account_identity TO bidder_read;
GRANT SELECT (id, is_active) ON auction_app.account TO bidder_read;
GRANT SELECT (
  id, bidder_account_id, review_status, rejection_reason, missing_requirements, next_action
) ON auction_app.registration TO bidder_read;

CREATE POLICY identity_for_context ON auction_app.account_identity
  FOR SELECT TO bidder_read
  USING (
    provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
    AND pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
    AND subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
  );

CREATE POLICY active_account_for_context ON auction_app.account
  FOR SELECT TO bidder_read
  USING (
    is_active
    AND EXISTS (
      SELECT 1
      FROM auction_app.account_identity AS mapped_identity
      WHERE mapped_identity.account_id = account.id
    )
  );

CREATE POLICY registration_for_owner ON auction_app.registration
  FOR SELECT TO bidder_read
  USING (
    EXISTS (
      SELECT 1
      FROM auction_app.account AS active_account
      WHERE active_account.id = registration.bidder_account_id
    )
  );
```

The dependency is registration → active account → matching identity tuple. The policy
subqueries run with caller rights and their referenced columns have explicit grants. The
inventory deliberately grants policy keys and the activity column for direct selection, so
correctness does not depend on subtle distinctions between same-table policy references and
subquery columns. The asserted identity's mapping is visible even when the account is
suspended. A suspended account and its registrations are filtered out. The `auction` table
and `registration.auction_id` have no read grant, and the runtime has no write grant.
[PostgreSQL CREATE POLICY](https://www.postgresql.org/docs/current/sql-createpolicy.html)

The parameterized API query projects only bidder-facing fields. A runtime session with arbitrary
SQL authority can assert a different valid tuple. RLS still protects ordinary queries that omit
the ownership predicate. A join-only design with the same column grants would let any query under
that role read those columns across all registrations. Keep invoker RLS and review the exact
grants in the SQL above as part of the migration. [Accepted database and authorization contract](Architecture.md#database-and-authorization-contract) · [PostgreSQL row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

A single `app.account_id` setting would first need a narrow, separately reviewed PostgreSQL lookup
to resolve the verified tuple to an active account, with explicit privileges and an ordinary denial
on no match. A policy using that setting must still check current activity with registration
ownership in the read snapshot. If a UUID cast is used, normalize absent or empty context to SQL
`NULL` so it filters rows. A malformed value reaching the cast causes a database error reported
as a service error. This alternative adds a lookup and an authorization seam to the first slice.

###### Request and transaction

1. For the proposed `GET /registrations/{registrationId}` route, verify the Cognito access token
   signature, issuer, expiry, token use and allowed bidder app client. Derive the provider, issuer
   and subject from the verified claims and trusted configuration. Return 401 for invalid or
   missing credentials, including staff-pool and ID tokens. Return a service error when necessary
   signing keys are unavailable. The request supplies only the registration identifier for the
   lookup. Treat a malformed identifier as a missing registration after authentication.
2. Use one pooled connection. Runtime code changes database configuration only inside a transaction
   with `SET LOCAL` or its equivalent. The candidate verifies that all three identity settings
   are absent or empty before the transaction and discards a contaminated connection. The
   database reviewer may approve removing the per-request pre-check if the actual wrapper and
   pool can establish and verify an equivalent clean baseline. Do not rely on a pool reset query
   between transactions. [PostgreSQL SET](https://www.postgresql.org/docs/18/sql-set.html) · [PgBouncer reset behavior](https://www.pgbouncer.org/config.html#server_reset_query)

   Begin a `READ COMMITTED READ ONLY` transaction and set all three verified values with parameterized
   `pg_catalog.set_config(name, value, true)`. Run the following parameterized query in the same
   transaction on the same connection. [PostgreSQL configuration functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET)

   ```sql
   SELECT review_status, rejection_reason, missing_requirements, next_action
   FROM auction_app.registration
   WHERE id = $1::uuid;
   ```

3. Commit or roll back before reuse. Discard the connection if cleanup cannot be confirmed.
   Transaction-local settings restore the previous session value, which is why a clean baseline
   matters. The lookup and policy checks use one statement snapshot. A suspension committed before
   the snapshot takes effect immediately for this lookup. A read already in progress may finish.
   [PostgreSQL SET](https://www.postgresql.org/docs/current/sql-set.html) ·
   [Read Committed](https://www.postgresql.org/docs/current/transaction-iso.html)
4. Return the same 404 for an inactive or unmapped identity and a missing or other-owned
   registration. Treat database failures as service errors. For a visible registration return `status` and only supplied optional fields
   `rejectionReason`, `missingRequirements` and `nextAction`. Omit NULL fields. An empty
   requirements array represents a supplied empty list. Keep policy keys and private information
   out of response and logs. The accepted five-minute logout/revocation bound remains an
   implementation and deployed verification gate. The practical default is short-lived access
   tokens, local validation and refresh-token revocation on logout. Exercise actual Cognito and
   applicable browser-session behavior separately.

###### Required evidence for the slice

Select and pin the server version, then run the candidate and actual migrations with synthetic
data in a disposable instance. Record the exact roles, grants, commands and results. The proposal
has had a documentation review. Live SQL and role behavior still need verification.

- **Constraints and API.** Provision two bidders in the same auction and one of them in another
  auction. Exercise both own reads and the shared 404 for other-owned, missing, unmapped and
  inactive cases. Exercise invalid and wrong-pool tokens, same subject in different pools,
  signing-key failure, duplicate tuples, blank tuple parts, orphaned FKs and duplicate
  bidder-account/auction pairs.
- **Effective privileges.** Through the intended parameterized operation verify the returned
  fields and ownership. As the actual runtime login, verify direct policy-column reads only
  on visible rows and denial for `registration.auction_id`, direct writes, unrelated functions
  and role switching. Exercise absent, empty and unmatched context. Revoke a cross-relation
  dependency grant in the fixture and demonstrate a permission error. Confirm the accepted
  arbitrary-SQL context limitation with synthetic identities.
- **Pool and snapshots.** Reuse a physical connection after commit, rollback, failure,
  cancellation and timeout. Verify denial before setting the next context and disposal after
  contamination or uncertain cleanup. Force suspension before one read snapshot and during
  another. Check local token behavior and exercise the real Cognito and browser path separately
  under the deployed verification rules.

##### Review gates and pending decisions

| Before | Review and required evidence |
| --- | --- |
| Protected read migration | The database reviewer confirms the directly readable policy columns and shared account keys against the approved direction. Review the migration SQL and role manifest, then require the tests above against the pinned server version before accepting the slice. |
| Bid, proof and closing writers | The auction reviewer and engineer finish the proxy rules and verify the actual lock graph. Force same-key requests for two auctions with a third bidder making progress in the second auction while a duplicate waits. Cover commit, rollback, payload conflict, lost response, access denial, revocation, exact-deadline behavior, one bidder using two independent auction limits, concurrent limit reductions, extension versus close, duplicate workers and restart. Use the same group lookup for one-member and shared groups in bid, HTTP read and close. Compare effective deadlines with the implicit registration cutoff. Exercise proof finalize immediately before, at and after cutoff, against a last-lot transition in both orders, and before cutoff with commit afterward. Verify late recovery, digest or version mismatch and preservation of the current proof after a failed replacement. Confirm the boundary rule and failure/retry outcomes with the owner. |
| Capacity acceptance | The operator supplies largest close group, total lots and groups, expected concurrent auctions, bid/retry bursts and close bursts. Agree numeric limits for p99 lock wait and bid decision latency, suspension delay and oldest overdue lot. Use representative synthetic counts and separate sessions. Measure group-row writes, due-query plans and scans, queueing and progress while a second auction stays busy. The group-based model is recommended on invariant and write cost grounds. Capacity remains unverified. |
| Sale, invoice and settlement | Owner and finance ratify the frozen sale facts and formula. Confirm zero-total invoice eligibility. Verify sale mutation grants, complete invoice issuance, rounding, signed balances and refunds. Keep the auction lock on invoice issue unless the review proves a fixed lot set for issuance, immutable terminal outcomes and immutable sales, including the effect of permitted exceptions. Cover pre-opening additions and issue racing the last close. Force overlapping allocations, multi-invoice order and refunds versus finalization in both orders, including an invoice-holding refund inserting a follow-up while finalization holds the draft and waits on the invoice. Force the allocation flag change against the follow-up FK. Prove foreign-key and uniqueness waits and the absence of an invoice-to-draft edge before authorizing the settlement writer and reconsidering its lot locks. |
| SSE freshness | Owner decides whether to retain the accepted evidence requirement or approve the invalidation-only candidate and its stalled-dispatch UX trade-off. Verify the chosen contract with snapshot races, duplicates, stale responses, missed hints, restart, queue overflow, stalled dispatch, reconnect, authorization changes and browser resume. Measure commit to display and applicable detection and recovery bounds through the actual browser and proxy under representative load. |
| Release safeguards | Verify proof access, audit tamper-resistance, outbox failure and SSE freshness recovery, and rehearse restore and writer fencing. Record local and deployed evidence separately. |

The next engineering review is the shared-account protected read, including the exact DDL,
effective privileges and pool behavior. The owner can decide the SSE freshness trade-off and
proof cutoff rule separately. The writer reviews own the remaining lock and sale contracts.
Backend implementation, migration and concurrency tests, capacity verification and release
acceptance remain pending.

#### Database and authorization contract

PostgreSQL is the durable source of auction truth. The database is being rebuilt. A local
protected-registration-read slice now has a role manifest, migration, RLS policies and synthetic
verification; the wider schema and deployed configuration remain unimplemented or unverified.

Apply the [identity and protected-read contract](#identity-boundary-and-protected-registration-read)
to database access. Validate trusted hosts without using a host to select a business.

Design protected tables, keys, referential integrity, policies, grants and function ownership
as a unit. Runtime roles must not own protected tables, have superuser or RLS-bypass privileges,
or inherit equivalent authority. Use narrow worker permissions and transaction-local context;
verify context resets on both commit and rollback. Review and test effective privileges, including
indirect calls, role memberships, function owners and direct database access.

The [protected registration read](#identity-boundary-and-protected-registration-read) and
[auction publication](#auction-publication) sections describe the local slices. Their
[verification records](Verification.md) identify the tests and remaining deployment gates.
Transactional PostgreSQL audit alone does not establish the release's full tamper-resistance
requirement.

Protect proof documents in private, encrypted installation-scoped storage. Validate uploads,
restrict access to the owning bidder and active staff, use short-lived access and audit required access.
Do not place proof contents, private links, tokens or secrets in logs. Preserve consequential audit
history and apply role-specific projections and redaction to all access paths.

The [product spec](../specs/001-first-release/spec.md) and [decisions](Architecture.md#product-and-architecture-decisions) describe accepted outcomes and unresolved review.
Design the schema and privilege manifest incrementally; use synthetic data and disposable databases
for verification in an approved isolated environment. The earlier implementation and its evidence are available in Git history.

See the [accepted critique interview decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

The approved first-release logical design and staged physical review are detailed in the
[database design](Architecture.md#auctionpro-first-release-database-design); its decisions and open questions remain
applicable to each selected slice.

#### Transaction schema, locks and privileges

The owner accepted [issue #9](https://github.com/amir-candido/auction-pro-si/issues/9) as a
completed design review with blockers. Its schema, interfaces and lock order are candidates for
review, not an approved protocol or evidence of implemented controls. Apply later accepted identity,
authorization and database decisions to the relevant slice; completing this review did not approve
dependent implementation. Reconcile schedule and access interactions before protocol approval.

The review identified these logical records and invariants for the bid and close design; they do
not prescribe a final physical schema or direct table access:

- Preserve a stable principal binding to verified provider, pool and subject; auction and lot
  identities; and registrations unique to a bidder and auction. References must preserve the
  auction and registration relationship, including a lot's membership in a group in the same auction.
- Each visible lot needs one effective deadline and extension counter, on the lot or its shared
  group as appropriate. Mode, membership and lifecycle rules need enforcement beyond composite
  foreign keys. Current registration eligibility and leading/won counts must be checked under the
  reviewed transaction protocol.
- A retained bid request is unique by bidder and request key and stores the canonical lot, maximum
  in integer CAD cents and original decision. Enforce that an incomplete claim cannot commit,
  including on privileged-function errors and direct paths. Accepted bid identity and order, price,
  leader, counts and at most one terminal outcome per lot require consistent constraints and atomic
  transitions. The exact proxy calculation and physical constraints remain to be designed.
- Audit, notification and refresh intents need stable logical effect identities at the transition
  and recipient/channel granularity where applicable. Commit required effects with the business
  change and dispatch afterward; a sequence alone proves neither semantic uniqueness nor commit
  order. Email and SSE dispatch are outside business transactions.
- A proposed server-maintained schedule revision covers inputs and edits that can change a
  regeneration result, including membership and manual edits. Under the auction lock, compare the
  preview's base revision, revalidate, apply and increment atomically. Define preview binding and
  the full invalidation set; a revision is concurrency control, not authorization.

Store deadlines and decision times as unambiguous instants with consistent database precision;
choose precision and input rounding and test equality at stored precision. Sample decision time
once after locks and fresh reads. The schedule rules above govern extension and postponement.

##### Candidate lock order and writer inventory

The review's candidate uses READ COMMITTED and fresh statements, a principal lock `P`, a bid
request-key claim `K` and an auction lock `A`. It proposed `P FOR SHARE` for protected actions,
ordered principal locks in the strongest required mode for global access changes, and
`A FOR NO KEY UPDATE`, held until transaction end. Subsequent group, lot and registration writes
follow the auction lock in that class order and ascending immutable ID order. These modes and
edges require review against actual SQL and later decisions; they are not a proven lock graph.

| Writer | Candidate ordering and boundary |
| --- | --- |
| Bid or replay | `P → K`; a new bid then takes `A`, rereads decision state and commits the decision and effects. A conflicting replay uses a fresh authorized read of the original resource without taking `A`. |
| Close worker | `A → group/lot/registration → outcome and effects`, one lot per transaction; selection is advisory and state and deadline are reread. |
| Withdrawal, postponement, schedule, publication or start change | Actor `P → A → affected group/lot and effects`; recheck current state, permissions and applicable deadline. |
| Registration, terms, proof review, limit or auction eligibility | Actor `P → A → registration and effects`; review any target-principal policy or lock dependency. Document transfer stays outside the transaction. |
| Global account change | Lock actor and target principals in immutable-ID order, strongest mode first, then change status and audit; the candidate does not take an auction lock. |
| Creation, provisioning, repair and migration | Use separately reviewed paths and inventory their writes and authority. Drain writers and check invariants when migrating decision state. |
| Financial and exceptional actions | Their contracts remain separate; any writer of bid decision state must join the reviewed graph. |

The intended edges are `P → K → A → children → effects`, `P → A → children → effects`, and
ordered principal locks followed by role or audit work; workers begin at `A`. An auction-lock
holder must not acquire a conflicting request-key or principal lock in reverse order. Inspect
foreign-key checks and referenced-key changes, unique-index conflicts, cascades, policy functions,
triggers, deferred constraints, audit and outbox effects, and error and retry paths. Compatible
key-share checks on immutable keys do not by themselves prove the complete graph.

##### Identity and effective authority

The API verifies Cognito identity and the database determines current local permissions and
ownership. Bind the verified provider, pool and subject to transaction-local context on the same
connection used for protected work. `SET LOCAL` limits context lifetime; it does not itself prove
who is allowed to assert that identity. The trusted application/database boundary, SQL-capable
role threat model, provisioning and binding recovery require explicit review. An unverified
subject must not attach to an existing principal or rebind historical identity.

Review actual login and execution roles, memberships, `PUBLIC` grants, table ownership, RLS,
function owners, search paths and nested calls together. Runtime roles must not own protected
tables or bypass RLS. A security-definer function can execute with an owner's authority; neither
the existence of a function nor FORCE RLS alone proves correct identity binding or constraints on
all privileged roles. Locking reads also have privilege and RLS implications: verify that the
actual role can perform required locks without gaining unintended writes. Closing workers need
only narrow candidate and one-lot closing interfaces, with no broad private-data access.

Set context inside each transaction and verify that connection reuse after commit, rollback,
error, timeout, cancellation or abandonment cannot expose a previous identity. Review absent or
malformed context and direct and indirect access using actual effective privileges. Global
revocation coordination and auction-specific access predicates must preserve the replay rules;
bidding ineligibility alone does not remove access to an owner's historical decision.

##### Review and verification requirements

Before approving the complete protocol or dependent implementation, review actual schema, SQL,
constraints, roles, function owners and every participating writer and implicit lock; demonstrate
that failure and retry paths do not create unsafe reverse edges. Specify complete-request
enforcement, worker snapshot materialization, preview revision binding, timestamp precision and
logical effect uniqueness. Later identity and staff decisions must be reconciled with the concrete
interfaces; do not assume the original review's open inputs remain unresolved or are automatically
satisfied.

Use synthetic data, actual runtime roles and independent PostgreSQL sessions to exercise bid and
close in both orders, extension, postponement, withdrawal, group caps and equality, competing bids
and cross-lot limits. Force global and auction-specific revocation against bid and replay, including
a bid waiting for the auction lock while suspension waits for the principal. Check request-key
conflicts, changed payloads, rollback, timeouts and unknown commits; worker overlap and restart;
stale previews; and exact state, counts, audit and intent effects. Test identity binding, RLS,
direct and indirect access, alternate search paths and context reset on reused connections.

Agree representative bid rates, closing bursts, concurrent auctions, worker cadence and concurrency,
test duration, decision and lock-wait latency and oldest-overdue ceilings with the operator. Measure
revocation latency, worker pass duration and snapshot resource use. The issue #9 review ran no
PostgreSQL, security, concurrency, worker or capacity tests and established no throughput,
starvation-free progress or latency guarantee.

### Bidding and closing

#### Bid transaction contract

The API authenticates the caller and validates the request boundary. The auction decision and all
accepted state changes belong inside a database transaction; do not move bid rules into handlers.
PostgreSQL remains the source of truth. This is an accepted requirement, not an implemented design.

Within the reviewed transaction protocol, check current identity, permissions, registration
ownership, eligibility, auction and lot state, current amount, applicable limit and effective
deadline. Capture the decision time after all decision locks and fresh state checks. A bid decided
before the deadline may commit later; closing must observe its result and any extension. A bid
decided at or after the deadline is rejected, even if submitted earlier.

Retain committed request identities, comparison data and original outcomes without expiry.
Reauthorize retries; return the original result without repeating side effects for the same request,
and reject changed payloads. Present the original decision separately from current lot state. If a
result is uncertain, preserve that uncertainty and safely check or retry the same request.

The [accepted auction-row locking direction](Architecture.md#auction-row-locking-direction---2026-11-30)
serializes auction-changing transactions. The complete
lock graph, revocation coordination, all participating writers, detailed protocol and representative
contention evidence remain open. The transaction must keep accepted bids, leader and winning counts,
soft-close effects and required audit/outbox effects consistent. Rejections and rollbacks must not
produce accepted state or extensions. Email is delivered outside the transaction.

Use real concurrent synthetic PostgreSQL transactions to verify lock waits, late bids, concurrent
bidders and limits, revocation ordering, both closing modes, retries, rollback and response loss.

See the [accepted critique interview decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

##### Proposed transaction map for review

This candidate covers ordinary first-release decisions. Exceptional interventions, the complete proxy algorithm and the physical schema remain open. The table names logical records. Review the resulting SQL lock graph before adopting it.

###### Review findings - 2026-11-30

The candidate is consistent with the accepted auction-row serialization direction, but is not
approved for implementation. This is a design review against the current contracts, not a proof of
the eventual SQL, privileges or performance.

1. **Writer coverage remains conditional.** The table covers the ordinary decision writers named
   in the current contracts, including global revocation, but exceptional interventions, identity
   provisioning and financial workflows are not specified. Before implementing each such path,
   identify every field it can change and coordinate any auction-decision write with A. Enumerate
   actual grants, functions, triggers, constraints and cascading effects with the schema; the
   logical table alone cannot establish complete coverage.
2. **The lock graph is not yet proven.** The proposed ordering and immutable keys address the
   documented foreign-key waits, but other unique-index conflicts, foreign keys, RLS policy
   functions, triggers and deferred checks may add edges. The principal lock held while a bid
   waits for A also delays revocation. Review the concrete SQL and effective roles, then force the
   documented concurrent schedules, including multi-principal operations and this revocation wait.
   Agree and measure an operational latency bound; no such bound is currently established.
3. **Replay needs a precise authorization seam.** Authentication and global principal status must
   be checked before lookup; the stored resource, not a potentially changed submitted lot, must
   govern authorization before either the original result or a payload conflict is disclosed. Define
   the database policy/function and the protected authorization decision point for that lookup,
   including concurrent auction-specific access changes. Verify denied access reveals no record
   existence and that a changed lot cannot substitute its permissions for the original resource.
   A separate snapshot is independently authorized and may reflect a later state.
4. **Worker ordering alone does not guarantee progress.** Selecting the earliest due lots with
   bounded batches and independent commits can repeatedly select a busy auction or contend with
   other workers. Define a narrow selection and retry strategy that gives other due auctions an
   opportunity to progress, bounds each wait and preserves fresh rechecks under A. Verify it under
   sustained contention and worker restart; agree the workload and oldest-overdue-lot target with
   the operator before claiming bounded progress.

These findings do not change accepted product behavior. The proposed replay, worker and lock details
remain subject to review; implementation and capacity acceptance require the evidence below.

The 2026-12-03 [combined replay and worker review](Architecture.md#review-and-verification-still-needed)
records proposed interfaces and outstanding schema, privilege, lock-graph and progress questions.
It does not approve the detailed protocol.

###### Proposed field ownership

These names describe a candidate schema, not existing tables. `principal(id, provider, pool,
subject, active)` represents a local account with an immutable ID and unique immutable verified
identity binding. Global account status coordinates on that principal. Determine all
principal locks and their strongest required modes before acquiring any, acquire them in ID order,
and do not later upgrade them. An implicit foreign-key KEY SHARE before the explicit auction lock
is compatible with NO KEY UPDATE; auction keys must remain immutable during ordinary operations.

`auction_participation(auction_id, bidder_principal_id)` holds the current registration state,
accepted terms version, proof review reference and status, winning-lot limit, and leading and won
counts. Preserve historical terms acceptances and proof reviews. Eligibility combines these facts,
auction requirements and global account status. Every writer of auction-specific decision state
takes the auction lock. Staff approval or a limit change locks the acting principal and auction,
not the target principal explicitly. Approval can coexist with suspension: a bid requires both an
active principal and eligible participation.

`close_group(auction_id, group_id)` holds the shared deadline and extension count. A lot's group
reference must identify a group in the same auction. All group writers hold the auction lock.
Closing an individual lot reads the group and writes no group state. Duplicate close attempts
must create exactly one terminal transition, its required audit event, and each required logical
notification intent exactly once.

Use READ COMMITTED. Acquire these locks in order, skipping inapplicable steps. Hold them to transaction end.

1. **Principal.** Maintain one stable local principal row per verified provider, pool and subject. Take FOR SHARE for a protected action. The principal is a local account keyed by immutable ID with a unique, immutable verified provider/pool/subject binding. Staff accounts and bidder profiles refer to it. Changes to global account status take FOR NO KEY UPDATE on the affected principal. Online writers cannot delete or rekey principals. When staff act on another principal's global access, acquire actor and target principal locks in ascending immutable ID order, using the strongest required mode on first acquisition. Then read current permissions. A missing binding denies access. Global revocation needs no auction lock. Auction-specific eligibility changes use the auction lock below. RLS, account-type checks and ownership checks still apply.
2. **Bid request.** Only the bid path claims a request, using the procedure below. No writer holding an auction lock may subsequently claim a bid request.
3. **Auction.** Take FOR NO KEY UPDATE on the single parent auction row for every operation marked A below. Use subsequent statements for fresh decision reads. Workers enter here through a narrow closing interface. All child writes follow the parent lock. For multi-row changes use group, lot, then registration order and ascending immutable IDs within each class. No ordinary operation holds two auction locks. Readers needing a coherent snapshot read it in one authorized statement.
4. **Time and effects.** After locks and fresh state reads, sample clock_timestamp() once for the decision. Use that value for every opening, expiry and extension comparison. Keep the transaction short. Commit required attributable audit, notification intent and domain changes together. Dispatch email and SSE after commit.

| Operation and caller | Locks in order | Fresh state and decision | Writes and required effects | Repeat or conflict |
| --- | --- | --- | --- | --- |
| Submit maximum, including self-raise (bidder) | Principal, request, A | Own registration, terms, proof, eligibility, limit and leading plus won count, auction, lot, maxima in acceptance order, increment, effective deadline and cap | Original result for a business decision. On acceptance also record bid, proxy price/leader, affected counts, applicable extension, audit and notification intent | Replay procedure below |
| Close one lot (worker) | A | Lot still open and due at decision time using its current group or individual deadline | Sold or passed, convert leading to won where applicable, outcome, audit and notification intent | Terminal or no longer due returns without effects |
| Withdraw open lot (authorized staff) | Principal, A | State, deadline, leader | Withdraw, end proxy competition, release leading position, reason, audit and notifications | Terminal lot cannot transition again |
| Postpone lot/group or extend registration deadline (authorized staff) | Principal, A | Applicable schedule, current deadline and allowed change | Revised deadline, actor, reason as required, audit and refresh intent | Recheck current schedule and expected prior value |
| Submit/resubmit registration, accept terms, submit replacement proof (bidder) | Principal, A | Ownership, published terms version, submission window and current review state as applicable | Registration, acceptance or reference to validated proof, review state, required audit and refresh intent | Check expected version and prior state. Object transfer occurs separately |
| Approve/reject registration or proof, suspend auction eligibility, raise/lower limit (permitted staff) | Principal, A | Target registration, evidence version, current decision, leading plus won count | Attributed decision, reason, limit or eligibility, audit, applicable bidder notice and refresh intent | Check expected version. Preserve existing bids |
| Publish/cancel auction or postpone start (staff) | Principal, A | Publication, start, schedule and permitted transition | Status or schedule, reason where required, audit and applicable notifications | Recheck expected state and decision time |
| Create auction, add/edit lots, configure opening prices, increments, terms, premium, deposit requirement, closing mode/window/duration/cap, generate stagger or assign groups (staff) | Principal, A for existing auction. Creation establishes parent | Publication and opening restrictions, group membership, configured deadlines | Permitted fields and schedule only, audit and applicable refresh intent | Reject stale edit or disallowed transition |
| Disable/enable account (authorized actor) | Ordered principal locks | Current actor permission and target state | Global authorization change and required audit | Recheck expected prior state. No fan-out across auctions |
| Record external deposit application, return, refund or payment (authorized finance actor) | Principal, financial protocol separately reviewed | Financial history | Financial records and financial audit. Manual proof approval governs bidding eligibility | No implicit eligibility change. Financial retry rules belong to finance contract |

Direct staff tools and repair jobs must use the same reviewed operations and permissions. Migrations that change decision state require exclusive maintenance with writers drained and invariants checked before reopening. At schema review enumerate every writable table/column, effective grant, function, trigger, unique index and foreign key against this map. Include implicit waits involving principal references in audit and bidder references on bids. A child write taking a conflicting principal lock after A would invalidate the proposed graph. Review role bootstrap and identity provisioning separately. Restrict direct DML, retain RLS and test with actual runtime roles.

**Request lifecycle.** Authorize the principal and ownership before exposing request information. Insert a claim unique on bidder and key with ON CONFLICT DO NOTHING inside the business transaction. Store the canonical lot and maximum in CAD minor units. A conflicting insert waits for the first transaction. After its commit, read the stored request in a fresh statement, reauthorize access to its original resource, then compare payloads. Return the original decision for a match, conflict for a mismatch, or a generic denial without exposing or changing the stored record. Replay authorization concerns present access to the result, independent of whether bidding is still open. Fetch the current authorized snapshot separately. After rollback the waiting insert can win and decide afresh. No pending claim commits alone. A known concurrency abort rolls back the whole attempt and permits bounded retry with the same key. On wait-budget exhaustion or lost commit acknowledgement report unresolved and retry the same key. Record operational failures separately. Select the wait and retry budgets against the agreed latency target.

The candidate unique key is `(bidder_principal_id, request_key)` within the installation database.
Compare lot identity and the submitted maximum in integer CAD cents. A replay returns the original
submitted maximum, decision time, outcome, reason and accepted bid reference where applicable,
separate from the current snapshot. A denied replay returns the ordinary access denial without
revealing a stored result, conflict detail or snapshot. The proposed unresolved response is
`outcome_unresolved`; the numeric wait budget and final response contract remain open.

**Review traces.** These traces specify allowed dependencies for the future schema.

- A bidder holds a shared lock on their principal, claims the key, then waits for A. A staff limit or proof decision holds the actor's shared principal lock, takes A and changes the target registration. The target's global permissions do not change. A concurrent account suspension instead locks the actor and target in ID order, changes the target's global state and commits without requesting A. Later protected actions read the committed suspension.
- A close worker holding A may insert audit, winner and notification references to existing immutable keys. A foreign-key check taking KEY SHARE is compatible with both SHARE and NO KEY UPDATE. This removes the specific reverse wait on a principal even during global revocation. Auction locks use NO KEY UPDATE for the same reason: two transactions acquiring foreign-key references before A must not both need to upgrade from KEY SHARE to FOR UPDATE. Review key-changing updates, cascades, deferred checks, policy functions, other referenced rows and triggers individually. A trigger updating a principal while closing violates this design. See the [PostgreSQL row-lock conflict table](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS).
- The pre-auction request claim may contain scalar comparison data. Its insert, including defaults, references and triggers, must never acquire a conflicting auction, lot or registration lock. Review any requests referenced by child writes for reverse dependencies. Require the complete decision before commit. No other path may edit a committed request.
- Use INSERT ... ON CONFLICT (bidder_id, request_key) DO NOTHING RETURNING ... . One returned row owns the new decision. Zero rows selects the replay path in a subsequent READ COMMITTED statement. That statement checks current access and ownership against the stored resource before returning any outcome or payload conflict. This read acquires no auction decision lock. Apply the same current-access rules when reading the separate snapshot. Limit claim waits with a transaction-local lock_timeout within an overall request deadline. On timeout roll back before responding. Reuse the same key on every retry and stop at the overall deadline. Numeric budgets require operator input and measurement.

**Shared close.** Store effective deadline and extension count once per group, or per lot for individual close. Under A, a qualifying acceptance, including a self-raise or immediately outbid maximum, advances the applicable deadline and increments its count only when the calculated candidate is later and the cap permits, as specified in the product rules. Other groups retain their deadlines even when schedules overlap. Select candidates by effective deadline, auction ID and lot ID, with bounded work and independent lot commits. Selection confers no claim. Recheck under A so a prior extension or postponement wins and an expired group cannot be reopened by ordinary postponement. After a worker restart, scan due open lots again. Record one terminal transition per lot and unique effect identities for its outcome. Report overdue open lots as finalizing, with age and last worker failure. Verify bounded progress when one auction is busy.

**SSE handoff.** Commit refresh intent with each relevant change. Auction serialization orders participating changes within one auction. It does not establish a cursor across auctions, private audiences or other writers. An allocated outbox ID cannot certify delivery through a commit. The [live-update contract](Architecture.md#sse-live-update-design) owns commit-ordered dispatch, snapshot reconciliation, restart invalidation and browser evidence. Require rollback-without-hint and committed-intent tests here, plus cross-transaction ordering and restart tests at that interface.

**Acceptance evidence still required.** Keep barrier-controlled, independent PostgreSQL session tests in CI with real grants and constraints. Force both orders for bid/close, extension/postponement/withdrawal versus close, simultaneous competing bids and equal maxima, cross-lot limit contention, eligibility/terms/proof/limit changes and global revocation versus bid or replay. Cover shared multi-lot close with overlapping staggered groups, self-raise at cap, duplicate workers, restart between lot commits, duplicate keys across auctions, changed payload, owner denial, rollback, deadlock retry and connection loss before and after commit. Assert exact outcomes, deadlines, counts, audit and effect multiplicity. Any invariant violation fails. Separately agree peak bids per second in one auction, closing burst, concurrent auctions, test duration and numeric ceilings for p99 lock wait, decision latency and oldest overdue lot with the operator before benchmarking. Report deadline misses attributable to queueing. Capacity acceptance requires measured results within the agreed bounds.

Also force a three-session schedule: hold the auction lock, queue a bid holding its principal lock,
then request suspension of that bidder. Release the auction and verify the permitted ordering and
denial of a subsequent bid. Measure revocation latency during auction contention as well as bid
latency. The principal lock lasts through commit, so a bid waiting for the auction delays global
revocation. No schema-bound lock proof, concurrent test result or capacity acceptance exists yet.

#### Auction rules contract

The accepted [first-release product spec](../specs/001-first-release/spec.md) and
[product decisions](Architecture.md#product-and-architecture-decisions) define auction outcomes, eligibility, schedules, bidding,
closing, invoicing and settlement. They describe requirements, not verified implementation.

A bidder may participate only when their current account, registration, accepted terms, proof,
deposit and other applicable requirements permit it. A bid must satisfy the current opening or
next required amount and the bidder's applicable winning-lot limit. A bidder cannot acquire two
counted leading positions for the same lot through a self-raise. Preserve accepted bid history and
protect other bidders' private identity.

A bid decision uses current state and the effective deadline after decision locks are acquired.
A bid decided at or after the deadline is rejected. A committed request identity and original
result are retained for safe authorized retries; changing the request conflicts and retrying must
not repeat its effects. An uncertain outcome remains unknown until safely resolved.

The auctioneer chooses individual or shared soft close before bidding opens. A qualifying bid can
extend the relevant lot or shared group according to the configured window, duration and optional
cap, subject to the calculated-deadline rule in the product spec. A due lot with an accepted bid
becomes sold; a due lot without one becomes passed. Withdrawal,
postponement and other staff actions require their specified permissions, reasons and audit.

Accepted state, winning counts and required audit and outbox effects belong in the relevant
transaction. Email delivery happens outside that transaction. The detailed lock protocol, rules for
exceptional actions and complete permissions remain open. See the [bid](Architecture.md#bid-transaction-contract),
[closing](Architecture.md#lot-closing-contract) contracts.

See the [accepted critique interview decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

#### Invoicing and external payment records

The owner accepted the issue #16 financial design direction, with implementation and verification
outstanding. Document-correction workflows in the historical proposal are outside current
first-release scope; the product spec governs scope. Auction businesses collect and return money
externally, and staff record those actions. Proof approval is not a financial receipt and there is
no automatic payment capture or deposit application.

After every lot is final or withdrawn, staff prepare one draft invoice per winning bidder and
auction. Before issue, recheck the complete eligible wins and require staff to refresh and review
changed contents. Drafts are private to staff and have no payment effect. Staff review and issue an
immutable snapshot of lot prices, buyer premium, separately entered tax and charges, total, due date
and external payment instructions. Use CAD and exact cent arithmetic; calculate each lot's premium
with half cents rounded away from zero before summing. AuctionPro does not determine tax rates.
Issue, attributable audit and notification intent commit together; delivery failure cannot undo it.

The proposed append-only financial logbook records signed invoice and deposit entries with real
account references, action, amount, external date, entry time, actor, applicable method/reference,
and linked reasoned reversals. Payments and deposits add; refunds and returns subtract. Applying a
deposit writes a deposit debit and invoice credit atomically under one action. Reverse both sides
of an application together. A wrong-invoice payment is reversed and recorded on the correct invoice
as two linked steps. A reversal corrects a record; it does not move money. Retain originals and audit.
Calculate invoice balance from the issued total and signed entries, showing due and credit
separately; calculate held deposits from their entries. Staff reconcile against external records.

Ordinary deposit application and return cannot exceed recorded held funds; reasoned corrections
and reversals are exempt so staff can repair discrepancies. Use an actor/action-scoped request key:
same payload returns the original result, changed payload conflicts, and the key remains for the
life of the affected invoice or deposit account, or both where applicable. Separately keyed entries
can still duplicate an external transfer, so staff must reconcile references.

The proposed transaction order locks invoice before deposit for an application; invoice actions
serialize on the invoice, and deposit-only actions on the deposit. Settlement finalization locks
the invoice and rechecks payment; a later refund or reversal records follow-up for an affected
finalized settlement in the same transaction. That boundary alone does not prove duplicate-lot
prevention or safe multi-invoice settlement ordering. Active staff manage financial actions; bidders
see only their own issued invoices and permitted history. Preserve RLS, narrow grants, attributable
audit and safe logs across documents, exports and alternate endpoints.

Owner and finance review remains for external reconciliation, refund and due-date semantics,
bidder-visible payment details and client-specific legal, tax, retention and invoice-number needs.
Test rounding, snapshots, invoice uniqueness, paired entries and reversals, request retries and
conflicts, ownership and RLS, transaction rollback, competing deposit actions and payment versus
settlement finalization with synthetic data. Verify notification and recovery behavior separately;
the review ran no financial implementation tests.

#### Seller settlement

The owner accepted the issue #17 design direction with open decisions and verification blockers;
it is not implemented or verified. Document-correction workflows in its historical proposal are
outside current first-release scope. Staff manually select a seller's eligible sold lots whose
buyer invoices are fully paid and which are not already in a finalized settlement. Unpaid lots
remain for a later settlement. Treating zero amount due, including an overpaid invoice, as fully
paid remains a finance decision. Drafts do not reserve lots or move money.

Staff review proceeds, the agreed seller commission rate, described adjustments and separately
entered taxes before finalizing. Use exact CAD cents and rates, rounding each lot's commission
half cents away from zero before summing. The proposed server review persists its reviewer, time,
draft revision and displayed input facts or versioned fingerprint. Finalization names that exact
review, locks and rereads the inputs and rejects any stale revision or changed facts; an edit
waiting behind finalization rechecks status. A negative total blocks review and finalization and
leaves the draft editable until its business workflow is decided.

Finalization atomically records audit, an immutable snapshot and allocations with a uniqueness
constraint preventing a lot being finalized twice. Snapshot the seller and auction, lots, prices,
invoice eligibility facts, commission agreement and rate, currency, calculation and rounding version,
ordered tax and adjustment details, total, selected review, actor and time. Staff download and
deliver the statement externally. Regeneration uses retained facts rather than current master data
and reproduces financial content, not necessarily identical bytes; legal fields and artifact
retention remain open. Download failure does not undo finalization.

Staff record external seller payments only after they occur, with date, method, amount, actor and
available reference. Show multiple payments, amount owed and overpayment separately, with no
automatic recovery. The proposed signed settlement logbook distinguishes external returns from
recording reversals and links corrections to a stable external-payment action. Require attributable
reasons and retain the original history; do not present a recording correction as a new transfer.
The proposal's idempotency key is scoped to settlement and action, binds the originating actor and
canonical payload, and is retained for the settlement's life. Reauthorize retries, return the
stored result only for the same actor and payload, and reconcile separately keyed transfers manually.
The logbook extension, overpayment handling and correction mechanics still require review.

The candidate READ COMMITTED finalization order is draft → stable seller/auction commission
agreement pointer → buyer invoices in ascending ID → selected lots in ascending ID. A rate writer
locks the same stable pointer before installing a new version. Protect and recheck reviewed facts
through commit; sale price and seller assignment cannot be assumed immutable without an enforced
contract. A buyer payment change that commits first is seen by finalization; if finalization wins,
the later change opens a staff finance follow-up without silently changing the snapshot. A proposed
follow-up reference through invoice and finalized allocation avoids a specific settlement-row
foreign-key deadlock only if the actual foreign keys and lock modes prove compatible. Review all
writers, allocation updates and implicit locks with the auction protocol before implementation.

Active staff manage settlements; sellers have no portal. Audit draft, review, finalization, payment,
statement access and follow-up actions with current authorization. Confirm statement requirements,
commission precision, negative totals, overpayments, reconciliation responsibilities and any
separation of duties with the owner and finance representative. Use synthetic real-transaction
tests for stale reviews, overlapping lots, rate and sale changes, multi-invoice lock ordering,
payment/finalization races, foreign-key waits, retries, authorization, rollback and reproducible
financial content. Restore and external-payment reconciliation require a separate exercise.

#### Staggered schedules and soft close

The owner confirmed the issue #8 schedule design review. Its rules describe agreed product
behavior, not verified implementation or release acceptance. Staff order lots and generate
staggered deadlines from a starting deadline and a positive interval. The start applies to the
first lot or shared-close group; add one elapsed interval for each subsequent lot or group.
Show each lot's deadline before publication and to bidders afterward.

In individual mode each lot has its own deadline and extension count. In shared mode each
group has one deadline and count; a qualifying extension affects all open lots in that group,
not other groups. Extensions can make groups overlap or finish in a different order. Generate
shared groups from a positive whole number of consecutive ordered lots; any remaining lots
form a smaller final group. Before bidding opens, staff may adjust individual deadlines and
group assignments, including giving different lots or groups the same deadline. A lot moved to
a group takes its deadline. Review and confirm changes before regeneration replaces existing
deadlines or assignments, including manual edits; reject a stale preview and require a new review.

Every lot deadline must be later than bidding start. Before postponing the start to or beyond a
deadline, staff must first adjust the affected schedule. A lot added after publication needs a
valid deadline and, in shared mode, exactly one group before bidders can see it. Published
pre-opening schedule edits show updated deadlines and a visible change notice to bidders and
are audited; email requirements remain for notification design.

The review records closing mode, trigger window, extension duration and optional cap as fixed
before bidding opens. The window and duration are positive, with duration at least the window;
a configured cap is a positive whole number, and an omitted cap means unlimited extensions.
For an accepted bid decided at or after the trigger-window start and before the effective
deadline, the candidate deadline is decision time plus duration. If the cap permits and the
candidate is later, advance the lot or group's deadline and increment its count once; if equal,
change neither. At the cap, valid bids before the deadline remain possible without extension.
An accepted self-raise or immediately outbid maximum can qualify; a rejected bid never extends.

After opening, staff may postpone an unexpired open lot or group with a reason, attribution and
audit; show bidders the reason and revised deadline promptly. Ordinary postponement neither
consumes nor resets the extension count. Ordinary edits cannot shorten deadlines, reopen expired
lots or move lots between shared groups. Withdrawing a lot does not change its group's deadline
or extension count. Exceptional interventions remain to be specified.

Each auction has a named time zone for entry and display; store and compare deadlines as
unambiguous instants. Staff resolve ambiguous local times before applying a schedule and choose
a valid alternative for nonexistent local times. Generated intervals use elapsed time across
clock changes. Staff may edit the auction time zone after publication; changes are attributed
and audited.

Capture bid decision time after decision locks and fresh state checks. A decision at or after
the effective deadline is rejected; a decision before it can commit later and must be observed
by closing. Workers recheck the current deadline under the relevant lock; selection is advisory.
The concrete group and deadline representation, stale-preview comparison and transaction boundary,
time precision, audit and refresh effects, privileges and complete lock graph remain for review.

Verify the implementation with synthetic data and independent PostgreSQL sessions: bid and close
in both orders around a deadline; competing bids, postponement, withdrawal and close; shared-group
counts, caps and rollback; exact deadline and trigger boundaries; stale previews, schedule edits,
time-zone transitions, lot visibility, notices and audit. The review ran no PostgreSQL, worker,
concurrency or capacity checks. Worker progress and capacity targets remain open.

#### Bid decision replay

An active bidder may read their own retained bid decision even after the auction closes or their
registration is rejected, suspended or otherwise ineligible to bid. Reading a historical decision
is distinct from placing a new bid. Account-level revocation and other applicable current access
controls still apply. The owner accepted these access decisions and the ordering of the protected
authorization decision against auction-specific revocation: a read authorized before revocation
may finish; a read whose authorization snapshot follows the committed revocation is denied.

An identical authorized retry returns the original decision without repeating effects. The request
key is scoped to the bidder within the installation, and committed decisions do not expire. A
changed lot or amount conflicts only after access to the original resource is authorized. A current
auction snapshot is separate from the original decision and requires its own authorization. A
denial must not disclose or overwrite the retained decision.

The proposed protected read authenticates the provider, pool and subject, establishes
transaction-local context and checks the active principal. Following a request-key conflict, it
uses a narrowly granted, RLS-protected database operation to authorize the original resource before
revealing whether a decision exists or comparing the canonical lot and amount. The concrete policy,
claim behavior, privileges, side channels and coordination with global revocation and the lock
graph remain to be reviewed and tested; a statement snapshot alone does not prove the protocol.

Concurrent retries should wait for the first transaction where practical, then reauthorize its
committed result; after rollback a contender may claim the key and decide afresh. A timeout, lost
connection or unknown commit acknowledgement leaves the outcome unresolved: retry or check with
the same key. A claim must not commit without its complete decision. Wait budgets and response
details remain open.

<a id="closing-decisions"></a>

#### Lot closing contract

A due lot with an accepted bid becomes sold; a due lot without one becomes passed. Closing must be
idempotent, safe to retry and consistent with bids, extensions, withdrawal and winning counts.
Closing state, the outcome and required audit and outbox effects belong in the same transaction;
email is delivered separately and failure must not undo the outcome.

The accepted auction-row locking direction must be coordinated with bid decisions and other
participating changes. A closing decision must use fresh state and deadline information after the
relevant locks; it must observe a bid decided before the deadline that commits after it. The detailed
lock order, worker selection interface, bounded progress and retry protocol require review.

The [combined replay and worker review](Architecture.md#review-and-verification-still-needed)
links a proposed selection strategy and its unresolved scan, privilege and capacity questions.

Use narrowly privileged workers. Make failed or stuck finalizing work visible to operators; safely
retry without duplicate outcomes. Test sold and passed cases, bid-versus-close ordering, lock waits,
soft-close extensions, rollback, duplicate attempts, worker failure and recovery using synthetic
data and real concurrent transactions. Both individual and shared close modes are required.

The new closing implementation does not yet exist. See the [product spec](../specs/001-first-release/spec.md)
for acceptance requirements.

See the [accepted critique interview decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

Selection of a due lot does not reserve it or authorize closing it. The proposed worker obtains the
auction lock for each candidate in a separate short transaction, then rereads the lot and its
current individual or shared-group deadline and samples database decision time. It closes only an
open lot that is still due. A terminal, withdrawn, postponed or extended lot produces no close
effects. The terminal outcome, counts, required audit and notification intent commit together;
email is sent separately. Closing must be idempotent, including after an unknown commit outcome.

Bid and close decisions coordinate on the auction row. The detailed lock graph must include other
writers and implicit waits from policies, triggers, indexes, foreign keys, audit and notification
intent. The reviewed design must preserve fresh state checks and avoid reverse lock ordering.

### Workers

#### Email and notification delivery

The owner approved the issue #14 notification design review; implementation and delivery
verification remain separate. The first proposed journey is registration approval. Its transaction
commits the approval, audit and one PostgreSQL outbox intent together, unique by event, purpose
and recipient. Failure to write the intent rolls back the decision; after commit, email failure
does not undo it. Send through a narrowly privileged SES worker outside the transaction. Other
required notification journeys retain their own audience, content and failure-handling decisions;
schedule-change email requirements remain open.

[Issue #21](https://github.com/amir-candido/auction-pro-si/issues/21) tracks that approval-email
and shared-outbox slice; no implementation or verification was recorded in its evidence folder.

A worker claims bounded work in a short transaction and sends afterward. Record claim identity so
a late worker cannot overwrite a later resolution. An expired in-flight claim or ambiguous SES
response is uncertain, not automatically resent: SES might have accepted it before a timeout or
crash. Retry with bounded backoff only when known not accepted, including SDK retry behavior.
Permanent or exhausted failures and uncertainty need staff attention. An authorized deliberate
resend warns of possible duplicates and is attributable and audited. SES acceptance is not inbox
delivery, and exactly-once delivery is not promised.

Expose pending, accepted by SES, and needs-attention work, distinguishing failed from uncertain.
The worker reads only required notice and recipient data and cannot modify auction or registration
decisions or bypass RLS. The proposed send-time use of the current verified address requires review
of address verification and identity changes; a delayed notice identifies its decision and points
to current application status. Exclude private notes. Staff follow-up permissions and address
handling remain to be settled for the first journey. Provider support sees opaque references and
safe categories, not recipient details or message bodies.

Alert a named operator to worker failure, pending age and failure or uncertainty. Before release,
demonstrate an authorized way to identify and follow up on required post-acceptance failures,
including suppression, bounces and complaints; aggregate monitoring alone does not identify each
affected recipient. A targeted feedback mechanism is deferred unless the manual process proves
insufficient. Review SES account and region access and quotas. Proposed 90-day pruning of accepted
delivery details requires retention review; preserve deduplication for as long as the originating
event can be replayed and retain unresolved work. Pause sends after restore and reconcile possible
already-sent and missing notices before resuming.

Use synthetic tests for transaction rollback, replay uniqueness, failure without reversing approval,
bounded retries, ambiguous sends, expired claims and late workers, address changes, staff and worker
privileges, safe logs and audited resend. Exercise SES and failure follow-up through the separately
authorized user-operated deployed process. No implementation or delivery tests ran in issue #14.

##### Manual SES failure follow-up

The owner accepted the issue #20 design direction and deferred its mailbox experiment and deployed
verification; issue #20 remains open. A restricted installation-specific feedback mailbox plus
account-level suppression inspection is a candidate manual path, not a demonstrated control.
Silence means unknown, not delivered. Bounce and complaint forwarding can be delayed, incomplete
or duplicated; account suppression is not a complete per-message feed, and global suppression
cannot be queried. Reject, rendering-failure and delivery events require other reviewed routes if
applicable. An SES delivery event indicates recipient mail-server acceptance, not inbox placement
or reading. Agree the required event coverage and release consequence for each journey.

The proposed correlation requires one recipient per message and a protected mapping from each
returned SES message ID to its internal notification attempt. Verify that actual feedback carries
the matching identifier; missing or redacted recipient information cannot be assumed available.
An ambiguous send without a returned ID remains unknown with an owner, deadline and escalation.
Unmatched or duplicate feedback must not be guessed into a notice or automatically resent.
Authorized mailbox readers can see sensitive feedback; hand off only an opaque installation-scoped
reference and controlled category to a protected staff interface with attributable disposition and
audit. Complaint handling, suppression changes, resend authority and retention require owner and
security review. Do not expose raw feedback, addresses or message bodies in general logs or evidence.

Before a limited synthetic mailbox experiment, approve account, region, non-root profile, sending
and forwarding configuration, mailbox access, retention, disposal and observation window. Verify
receipt, category and matching message ID; this does not prove staff follow-up or release readiness.
Before end-to-end acceptance, implement and test the protected correlation and staff/audit path;
agree event coverage, named operator and backup, workload, inspection cadence, backlog and
detection/follow-up targets, monitoring and escalation. Exercise unmatched, duplicate and delayed
feedback, no-feedback uncertainty, mailbox outage, suppression and applicable event routes. If a
required failure cannot be detected, correlated or acted on within agreed bounds, the affected
journey remains blocked pending a reviewed remedy. SES production access and quota remain separate
user-operated deployed checks. No experiment or verification has run.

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
before the registration deadline. Scanning may finish later, but the bidder remains ineligible
until the applicable staff decision. Partial uploads and client-reported time do not qualify.
Reconcile the exact transaction timestamp and races with deadline changes before implementation.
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

#### Closing-worker selection and retry

The issue #4 review proposed a narrowly privileged interface that selects due open lot identifiers
and necessary ordering fields by observed deadline, auction ID and lot ID. Each pass materializes
a finite advisory snapshot, processes it in bounded pages and advances past busy, failed or
no-longer-due candidates. It then starts a fresh pass; newly due lots and changed deadlines are
reconsidered later. A restart discards the transient list. No auction lock or long-lived database
transaction is held across candidates.

Workers may select the same lot. Lock waits and transaction time are bounded; a lock timeout,
deadlock or retryable abort rolls back the attempt and allows scanning to continue. An unknown
commit outcome is retried through the idempotent close interface. Persistent failures must remain
visible and retryable. Selection and closing interfaces must expose only the access needed for
their work, without broad table access or RLS bypass.

The finite snapshot is a proposal, not a proven progress or latency guarantee. Its creation and
storage costs, worker cadence and concurrency, retry budgets, workload and acceptable overdue and
lock-wait targets need design and measurement. Operators need visibility into overdue open-lot age,
failure category and last failure, with appropriate alerts; failure reporting must not claim a
close outcome or depend on a rolled-back close transaction.

#### Review and verification still needed

Issue #4 was completed as a design review, not as an implementation or test result. Review the
actual schema, ownership, RLS policies, effective grants, function ownership and complete lock graph
together. With synthetic data, actual runtime roles and independent PostgreSQL sessions, verify
replay ownership and revocation, changed and missing keys, concurrent retries and uncertain
outcomes. Verify worker contention and revisiting, duplicate workers, restarts, transaction failures,
deadline changes and bid/close ordering, including shared groups. Check that outcomes, counts, audit
and notification intent occur exactly once, and measure progress under an agreed workload. No
PostgreSQL, security, concurrency or capacity tests ran as part of the issue #4 review.

### Live updates

#### SSE live-update design

**Status:** The live-update protocol needs design review, implementation and verification for the
new system.

The user selected SSE and removed periodic polling as a fallback. The former polling and WebSocket implementation was removed in the restart. Use synthetic data and obtain the required authorization
before deployment or real client data use.

##### Accepted product direction — 2026-11-25

The product owner approved authenticated live connections using the staff or bidder session,
server-side audience checks and ending access on credential expiry or revocation. Show “Live” only
when recent ordered delivery evidence has been reconciled with the authoritative snapshot. Start
testing with a two-second checkpoint interval and eight-second evidence expiry; these are initial
test targets, not measured guarantees. The owner also accepted an initial two-second test target
from commit to display under the tested capacity envelope. Technical review must define and measure
the complete commit-to-display and failure-detection bounds.

If freshness cannot be established, prominently mark the last displayed information potentially
stale and disable bidding. Reconnect automatically with backoff, offer manual retry and restore
bidding only after a fresh snapshot and renewed evidence. Apply the same recovery after a tab
resumes; do not add periodic polling. The server remains authoritative for bid validity and
deadlines even while the display is live. Test delivery failures, missed or delayed updates,
sleeping tabs, slow devices, authorization expiry and revocation, restarts, reconnects and
representative load; alert operators to unhealthy delivery. The detailed proof protocol, its
implementation and release acceptance remain open.

The owner accepted the practical timing direction on 2026-12-04: retain the initial targets
above, and check freshness on browser resume and immediately before submitting a new bid. A browser
that is suspended may not visibly mark the view stale within eight seconds. If the check cannot
establish freshness, disable new bidding and recover with a fresh snapshot and renewed delivery
evidence. Actual end-to-end timing, supported browser behavior and load remain to be measured; the
design review can conclude with those implementation and release blockers recorded.

##### Reviewable implementation proposal

##### Agreed checkpoint direction

The user agreed to ordered delivery checkpoints as the direction for freshness evidence. The design
contract requires technical review, implementation and release acceptance:

- Record each relevant change and its notification atomically in the business transaction. Deliver
  committed changes in an order supporting checkpoints that cover every relevant earlier commit.
  Allocation order is insufficient because transactions can commit out of order. A PostgreSQL
  commit-ordered change stream is one candidate, subject to review of permissions, operations,
  recovery, retention and alternatives.
- Send checkpoints through the same ordered dispatch, fan-out and browser stream as the hints they
  cover. Define the cursor, subscription handoff, audience filtering, checkpoint generation and
  proof, including idle periods, duplicates, gaps and restarts. A full or failed queue must invalidate
  the stream or force resync, never silently drop hints while continuing to certify delivery. A
  separate heartbeat cannot establish delivery health.
- Establish the stream before the initial authoritative snapshot and reconcile hints received
  during and after the read. Show “Live” only when an unexpired checkpoint is reconciled with the
  snapshot and all earlier hints have been handled. Coalesce refreshes safely; if a hint arrives
  during a read, refresh again as needed. Define how stale snapshot responses are discarded.
- Set and verify an end-to-end freshness bound, accounting for commit-to-dispatch lag, buffering,
  checkpoint age, browser delivery and snapshot completion. An old buffered checkpoint must not
  renew confidence. The approved initial test targets are a two-second checkpoint interval and
  eight-second expiry; the two-second commit-to-display test target requires detailed design and measurement. “Live” means caught up through a
  recent checkpoint within the agreed bound.
- On expired evidence, detected gaps, failed refresh or unhealthy delivery, show potentially stale
  information, offer retry and disable bidding until freshness is restored. Reconnect, tab resume
  and delivery restarts require a fresh snapshot and renewed evidence. Alert operators when
  delivery is unhealthy. Server-side bid and deadline validation remains authoritative.

Review and test the complete protocol before implementation, including a maximum time to detect
failure and a safe response if any bound cannot be maintained.

- Add authorized SSE streams to the Node API for the actual bidder and staff journeys. Use
  one multiplexed stream per view where practical. Validate the trusted host and resolve the audience on the server using current resource permissions; public
  hints contain no private bidder, proof or payment information. Review session expiration,
  revocation, origin, credentials and connection limits. Native EventSource cannot send arbitrary
  authorization headers; select a reviewed credential mechanism or fetch streaming.
  Define and test when an established stream loses access after account disablement, staff
  revocation, registration changes or credential expiry, including reconnection and any private
  queued messages. A connection established earlier is not continuing proof of authorization.
- Design bid and close transactions to record required notifications atomically. Review
  a narrow dispatcher that consumes committed notification records, fans hints out to authorized
  streams and handles retries, shutdown, worker failures, bounded queues and outbox cleanup. Do not
  assume a worker delivery status provides browser replay or end-to-end proof.
  Resolve how a process restart or lost event makes every affected client stale or forces resync.
- Use hints to trigger coalesced authorized HTTP snapshots. Establish the stream before fetching its
  initial snapshot, queue hints while fetching, and refresh again if a hint arrives during the read;
  prove this ordering and reconnect recovery in tests. Reconnect after failures with backoff and
  obtain a fresh snapshot. Show stale state when a stream, dispatcher or snapshot is unhealthy;
  heartbeat alone does not prove event delivery. Define how end-to-end delivery health is detected
  even when a socket remains open, without periodic client polling.
- Preserve effective-close behavior and server-side bid validation. Do not treat SSE payloads,
  browser state or dispatcher memory as authoritative. Handle finalizing, soft close, duplicate and
  delayed hints, failed reads, suspended tabs and authorization expiry. Document what users can do
  while the stream is unavailable; no periodic polling fallback.
- Configure the reviewed proxy for streaming, no buffering, timeouts and heartbeats. Test connection
  limits, slow clients, reconnect storms, installation separation and private-data authorization, committed bid and
  close delivery, rollback, snapshot races, dispatcher and API restart, and stale-state behavior.
  Verify actual authenticated browser wiring, not only helper tests. Load-test representative traffic.


Review is required before changing API route exposure, authentication/authorization, worker grants,
outbox behavior, database functions or infrastructure under the hard stops in `AGENTS.md`. This
proposal requires that review, implementation and release verification.

#### Bidding freshness

SSE provides refresh hints and authorized HTTP snapshots provide authoritative state. Establish
the stream before the initial snapshot. When freshness cannot be established, mark the affected
view stale and disable new bids; if the affected scope is uncertain, disable the whole bidding
view. An already-submitted bid decision remains recoverable through its separately authorized,
idempotent replay. Reconnect and browser resume require recovery. An open socket or heartbeat
alone is insufficient; periodic client polling and WebSockets are outside the approved direction.

The owner accepted initial test targets of two-second checkpoints, two seconds from commit to
display under a tested load envelope, and eight-second freshness-evidence expiry. Check freshness
on browser resume and immediately before submission. Browser suspension prevents an unconditional
on-time UI guarantee; the server independently checks eligibility and deadlines. These are targets,
not measured results. Issue #12 is a completed design review with implementation and release
blockers, not an approved protocol or verified behavior.

A protocol must cover every relevant committed change, including global account and permission
changes, registration, terms, cross-lot limits, bids, schedules and outcomes. Required refresh
intent commits with the business change. A generated outbox ID does not establish commit order.
Delivery evidence must follow covered hints through the same ordered path, include idle periods,
and be related to a snapshot known to include the covered commits. Preserve hints during reads,
coalesce safely and prevent late responses from replacing newer state. No snapshot that started
before a checkpoint can be assumed to include that checkpoint's commits.

Account for upstream lag, buffering, clock uncertainty and browser suspension when measuring
evidence age; receipt time alone is insufficient. A gap, lost listener or stream, restart,
overflow, failed snapshot or expired evidence must invalidate the affected view and trigger
recovery. Bound slow clients and handle authorization and revocation on private streams, including
idle streams. Close streams on token expiry and reauthorize snapshots; never put tokens in URLs or
logs or private data in refresh hints. Specify and verify stream-revocation timing separately from
the five-minute target for new requests.

The review considered PostgreSQL `LISTEN`/`NOTIFY`, logical decoding and a shared ordering lock;
none is approved. Its first candidate uses broad generic invalidations, transactional durable
intent and notifications, a listener per process or proven fan-out, ordered hints and single-use
markers, followed by a fresh authorized primary-database snapshot. Hints received during the read
keep the view dirty; a later marker renews evidence only after preceding hints are reconciled. On
listener loss, discard prior evidence and recover rather than assuming missed notifications replay.
Broad invalidation may create excessive snapshot load. Marker origin and resistance to forgery,
copying and delayed delivery, all-writer coverage, ordering, clock bounds and recovery remain
unproven. A notification queue failure can abort a transaction using `NOTIFY`; test atomic rollback
and operational response before relying on the candidate.

The timing candidate combines a database marker timestamp and an authorized snapshot's database
time sample with browser elapsed time and a tested uncertainty allowance. Clock changes, failover,
sleep and elapsed-clock behavior can invalidate its assumptions; detecting those conditions and
proving a conservative bound remain open. Sustained changes must not falsely restore freshness,
and capacity tests must establish whether recovery can complete within the intended workload.

Use synthetic end-to-end tests across browser, proxy, service and database for commits before and
during stream establishment and reads; delayed or reordered responses and markers; duplicated or
lost hints; queue pressure, rollback, restart and reconnection; sleep and resume; clock changes;
private-access revocation; and cross-lot changes. Measure actual commit-to-display, failure
detection and load. No database, browser-path, security or capacity checks ran in the review.

### Operations

#### Recovery and first-client acceptance

The owner accepted the issue #19 recovery review with open decisions and gates; no recovery
exercise, release acceptance or client commitment follows. The initial direction is a manual,
rehearsed replacement-instance restore from encrypted client-specific PostgreSQL base backups and
continuous off-instance WAL archives, with document versions and dependencies. The unverified
targets are at most 15 minutes of committed data loss and four hours from incident detection to
technical restoration. Restoration includes operator response, provisioning, replay and checks;
client reconciliation and authorization to resume are separate. Plan for 30 days of verified
recovery history, subject to cost and feasibility, and rehearse before a real auction, at least
annually and after material backup or recovery changes.

Maintain a version-controlled runbook and installation inventory of versions, configuration,
backup locations, identity pools, document storage, keys, DNS/TLS, monitoring and contacts, without
secrets. The candidate uses a dedicated versioned backup bucket with Object Lock, independently
scoped backup writer and restore credentials, and a separately administered client backup KMS key.
Governance-mode bypass, account and key administration, compromised writers and backup poisoning
remain residual risks; review appropriate protection with the client before a commitment. A
protected catalog of exact versions and hashes and independent restore verification can detect
later substitution but cannot prove a compromised writer created sound data. Protect key access
and deletion controls, alert on changes, and test break-glass decryption; deleted key material
cannot be recovered by Object Lock. Proof storage uses a separate installation key and requires
its own tested recovery access.

Verify base-backup integrity and a contiguous WAL chain, monitor archive failures and lag, and
measure loss against acknowledged synthetic commits near failure. A candidate daily base backup
and 60-second archive timeout require cost, load and recovery testing; neither bounds actual archive
delivery. Automatically restore an eligible chain at least monthly and before release, sampling old
and recent recovery points, in addition to full replacement rehearsals. A gap or failed integrity
check degrades the recovery claim. Agree support coverage, alert thresholds, escalation and a
four-hour phase budget, including realistic WAL replay, before making a client promise.

Fence the old host and workers from writes, requests and email before enabling business actions on
the replacement; DNS cutover alone is insufficient. Keep replacement traffic and workers gated
until technical checks and reconciliation. Reconstruct pinned artifacts and configuration, verify
roles, RLS, audit, identity, network, DNS/TLS and service dependencies, and test that the old host
cannot write or send. The initial approach assumes existing Cognito pools and subjects survive;
lost-pool identity migration requires a separately reviewed recovery design. Compare an intact
pool with restored database identities and permissions, and gate affected access when divergence
cannot be safely resolved.

Restore exact referenced proof versions, keys and audit; missing versions or keys fail closed and
block affected actions. Keep unreferenced versions for investigation under approved retention.
Reconcile restored bids and outcomes with available evidence without inventing bids or inferring an
outcome from email; suspend disputed lots. Pause email and handle uncertain sends through authorized
follow-up. Reconcile invoices, refunds, payments and settlements with client records without
automatically repeating external actions. Record discrepancies, evidence limits, decisions and
required audit; the client's authorized representative decides resumption under the auction terms.
Exception and bidder-notification workflows require their own reviewed design.

First-client acceptance is a separate evidence-based decision for a named installation and build.
Exercise synthetic staff and bidder journeys, both close modes, bid concurrency and retries, proof,
audit, financial records and notification failures. Verify installation isolation, authorization,
roles, recovery, migration, monitoring and representative bidding, closing, SSE and backup load.
Each claim needs its scenario, threshold, environment, build, observed result, reviewer and unresolved
exceptions; a plan or marker is not a pass. Agree workload and thresholds before tests and resolve
client-specific support, retention, residency and security decisions before real data. Deployed AWS
checks remain user-operated by default.

## Reading the bid and close contracts

Start with the [bid transaction flow](Architecture.md#bid-transaction-contract) for the bid decision and
the [close-worker operating model](Architecture.md#lot-closing-contract) for closing. These are the current
contract locations for their respective boundaries. The [engine rules](Architecture.md#auction-rules-contract)
describe product behavior; the [database design](Architecture.md#database-and-authorization-contract)
describes proposed data and isolation boundaries. Related sections must be reconciled with those
contracts rather than treated as independent approval of a conflicting recipe.

Use these distinctions at the point where a rule or example appears:

- **Agreed decision:** only the specifically identified product rule or operating decision is
  agreed. Its detailed design, implementation and verification can still be open.
- **Proposed detail:** a candidate design requiring the applicable review before implementation;
  approval remains open.
- **Unresolved question:** a decision or conflict that requires review. Do not fill the gap by
  assuming an example or existing code is correct.
- **Historical example:** retained context with its specific conflict and replacement or open
  question identified; use it for context during review.

Known incorrect recipes must be removed from the active specification or explicitly identified as
historical at their point of use. A retained example must state its particular limitation; a general
disclaimer alone is insufficient. Where a safe replacement depends on an unresolved design, describe
the contract and link the review question rather than inventing executable SQL. Reconciliation is in
progress, so older examples elsewhere may not yet follow these conventions.

Feature artifacts and evidence distinguish implementation and verification from release acceptance.

## Known unresolved specification questions

- **Bid decision time implementation:** The user agreed to the decision-time rule in the bid
  transaction section. PostgreSQL `now()` is transaction-start time and cannot implement that
  rule. Locking, applicable deadlines, implementation and verification still require review.
- **Close-worker implementation details:** The agreed [closing contract](Architecture.md#lot-closing-contract) describes the operating model. Its narrow
  selection interface and permissions, end-to-end lock order, deadline handling and implementation
  details still require review and verification. The former batch recipes did not establish
  separate commits and have been removed.
- **Live-update freshness:** An open SSE connection or heartbeat does not prove event delivery.
  The agreed checkpoint direction needs a reviewed protocol, bounded delivery and verification.
- **Idempotent bid responses:** The product owner approved separately presenting the original bid
  decision and a current authoritative snapshot, treating uncertain outcomes as unknown and safely
  retrying the same request. Permanent retention of committed request identities and results is agreed. The [recorded decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30) specify initial response fields and concurrent retry behavior; their detailed protocol and implementation require review.
- **Auction status and soft close implementation:** The product decisions below are agreed; review
  concurrent state changes, extension configuration and implementation against them. Review illustrative designs against the reviewed rules.
- **Registration state:** The former bid skeleton used registration state read before locking to
  evaluate limits. It was removed; the current limit and count must be read under the reviewed
  locking protocol.
- **System errors:** A rolled-back transaction cannot retain its own `SYSTEM_ERROR` attempt.
  Report failures separately, without claiming an unknown outcome failed or recording a false
  business rejection; the operational reporting and any separate persistence path require review.
- **Operational examples:** Older worker reporting references must be reconciled with the agreed
  host-based deployment direction and its unresolved monitoring design.

This list records known questions; a complete audit and applicable approvals remain open.

## Architecture: single-instance client deployment direction

Status: architecture direction agreed by the user, 2026-11-14; frontend hosting and API entry
point revised 2026-11-30. Detailed infrastructure, security
and operational reviews remain required before implementation and deployment. The former integration
proposal remains separate from this design.

### Decision and historical context

AuctionPro is an auction web app with a provider-operated installation and separate PostgreSQL
database per client. Each installation serves one auction business.
This replaces the former ADR-001 deployment topology (CloudFront/S3, API Gateway, Lambda, RDS,
RDS Proxy and EventBridge scheduling) for these installations only, including its prohibition on
separate client databases. Product, authentication, transaction, audit, privacy, observability and
scope requirements remain applicable subject to the ongoing design reconciliation. A deployment plan for this
repository still requires approval. The direct API entry point and its security controls require
detailed infrastructure and security review.

### Product and ownership

AuctionPro is operated by its provider for each client, with a separate EC2 instance and database
per client in the provider's AWS account. AWS Marketplace distribution and customer-operated AMIs
are not part of this direction. The client uses the application for its own staff, bidders,
auctions and lots. Provider access to customer data must be authorized, limited and auditable.

Each client will have its own domain or subdomain, including both provider-controlled subdomains
and client-owned domains. The exact domain onboarding, DNS, certificate and trusted-host
arrangements remain open for review. The provider will personally provide support. Clients should
be able to export their data, but the export design and subsequent retention are deferred.

Staff authorization, bidder ownership, privacy, audit, worker privileges and transaction
boundaries require design and verification. Isolation between clients must be enforced through
separately scoped infrastructure, credentials, access and storage; a separate EC2 instance alone
is not a complete isolation boundary.

### Production account and client resource isolation

On 2026-11-26 the product owner confirmed a shared provider-managed production AWS account
with dedicated client resources. Each client has a separate server, PostgreSQL database and
encrypted database storage; separate staff and bidder identity pools; private document storage;
a separately scoped encrypted backup location; and installation-specific credentials and
permissions. These are target boundaries, not evidence that they are implemented or secure.

Restrict each installation to its own resources, including backups and identity services, and
verify cross-client access is denied. Limit and audit individual provider access; use multifactor
authentication for administrators. Use a separate non-production account and synthetic data by
default. Review backup access independently from application access and test each client's restore.
Shared account administration and other shared services remain potential common points of failure
and require security and operational review. Production region, detailed resource and IAM design,
provider access policy and recovery arrangements remain open for review and approval before
real client data. The choice of account layout does not itself authorize deployment.

### Domains, network and deployment security direction

On 2026-11-26 the product owner accepted the following first-release direction. This is not
evidence of implementation, verification or approval of a detailed deployment design.

- Offer each client a provider-controlled address and support a verified client-owned domain.
  Agree responsibility for domain management and renewal during onboarding.
- Require HTTPS, automatic certificate renewal and renewal-failure alerts. Accept only explicitly
  configured hosts and trusted forwarding information; restrict browser origins and authentication
  callbacks to those required by the installation, and test rejection of invalid inputs.
- Keep the database and internal application services inaccessible from the internet. Use named
  administrator access with multifactor authentication and AWS Systems Manager without a public
  administrative login port, subject to detailed access and audit review.
- The product owner decided on 2026-11-30 that API requests will reach each installation's public
  EC2 instance directly, without WAF. Review request size limits, timeouts and rate limits, monitor
  abusive traffic and failures, and provide a process to resolve false blocks promptly. Test sign-in,
  bidding and live updates; rate limits do not replace authentication or authorization.
- Deploy known, tested versions and record the version per client. Before database changes, check
  backups and recovery readiness and have a tested rollback or forward-fix plan. Schedule disruptive
  updates outside auctions unless an urgent security fix requires otherwise; alert on update and
  certificate renewal failures.

The proxy and network details, deployment and operational security review, and capacity
remain open. No deployed AWS action or production use is authorized by this direction.

### Proposed application boundaries

Each installation has its own configuration for branding, trusted hosts and operational settings.
Trusted-host validation remains a security requirement, but the host does not select an auction
business. Staff authenticate as individual users; all active staff have staff privileges. Bidder identity resolves to that bidder's profile and registrations. Every
private registration or proof operation must verify ownership or active staff status for
that operation. Public catalogue access exposes only public auction and lot data.

The host design must define the trusted proxy boundary, permitted hostnames and normalization,
forwarded-header handling, and rejection of missing or unrecognized hosts. Test direct and proxied
requests, spoofed headers and local overrides in each applicable environment. The removed host resolver and its local/dev override are historical, not evidence of production host trust.

PostgreSQL remains authoritative for auction state and audit. Application, migration and worker
roles remain separate; workers receive only the access necessary for their functions. Bid placement
and closing remain transactional database operations with their existing concurrency, idempotency,
deadline and audit guarantees. The data model does not by itself decide whether a
particular table needs another database policy; review the data and access path before changing its
protection. The deployment process must support building a database from scratch. No existing database
is authorized for deletion by this direction.

This is a target for review; only selected backend slices are implemented. Detailed
identity, sessions, authorization, schema, migration, proof access, worker privileges and transaction
designs must be reconciled before protected behavior changes.

### Deployment topology

Initial deployments target AWS EC2 through CI/CD. The pipeline and deployment mechanism require
design and review; this direction does not authorize deployment.

Define infrastructure using reviewed, version-controlled AWS CDK code. The CDK implementation,
bootstrap resources and permissions, stack boundaries and pipeline integration require design and
review before provisioning.

Serve the separate staff and bidder frontend builds from S3 through CloudFront over HTTPS using
explicitly configured domains. Keep the S3 origins private and restrict access to CloudFront.
Use S3 and CloudFront from the first deployed preview tracer. Review the distribution, bucket,
domain and deployment arrangements for installation isolation.

Each installation has one EC2 instance with a public IP, receiving API requests directly over HTTPS,
and running Docker containers for the Node HTTP API, PostgreSQL, and close and email workers.
CloudFront serves the frontends and does not filter direct API traffic. WAF is not part of this
direction; the instance must handle unwanted traffic. Design and review TLS termination, the proxy,
security groups and request controls; expose only required web ports and keep internal services
private. A single instance is a point of failure; review capacity and recovery before release.
Persist PostgreSQL on a dedicated encrypted EBS volume, separate from container filesystems;
the database is not internet-accessible. Restrict administrative access and use Systems Manager
or another reviewed path. The instance has outbound access to only the services it needs.
Configure frontend asset caching and deployments to support compatible releases. Do not cache
authenticated API responses or SSE streams; review routing, authorization headers, timeouts and
reconnection, and verify live-update freshness through the deployed path.

**Browser sessions (product direction accepted 2026-11-25):** Use separate staff and bidder
Cognito sign-in with authorization code and PKCE, and keep browser credentials in tab memory only.
Use a five-minute access-token lifetime, a 15-minute ID-token lifetime and an eight-hour refresh lifetime with rotation. Reloading or
closing a tab clears its credentials; provider sign-in may ease reauthentication. Protected actions
require current application authorization. Cognito-only revocation may not be visible to offline
token checks until the access token expires. Sign-out clears the tab and attempts provider revocation;
do not claim remote revocation succeeded if it failed. The complete deployed flows have not been
verified; review security and exercise the actual Cognito and browser flows before release. The [recorded access and session decisions](Architecture.md#access-sessions-and-audit) describe the
agreed behavior; the detailed implementation and deployment dependencies remain open.

Continue using Cognito for staff and bidder identity, private S3 for proof documents, and SES for
outbox email, subject to a reviewed per-client resource and IAM design. A separate private S3
backup location stores database backups and WAL. The per-client staff and bidder identity pools are already decided. Review the allocation of DNS,
email and other resources, and independently enforce access, lifecycle and quotas. Do not use shared
buckets merely for convenience without a reviewed isolation and recovery model. Review instance profile and container access to instance metadata:
an instance role is not a per-container security boundary. Supply credentials securely and never
embed them in images, logs, repositories or public configuration.

The proposed network does not assume a NAT gateway, interface endpoints, RDS Proxy or API Gateway.
Verify outbound service access, DNS, trusted hosts, TLS, Cognito callbacks, CORS, S3 presigning
and SES for the actual design. SSE is the selected live-update transport, with HTTP snapshots on
initial load, hints, reconnect and explicit recovery; periodic client polling and WebSockets are not
part of the target design. Scheduled server-side workers remain necessary. Review and verify authorization, disconnect behavior, delivery health and
bounded handling of undelivered events before relying on SSE. PostgreSQL remains the source of truth.

### Correctness and worker operation

The HTTP server must implement reviewed request authentication and authorization. Preserve the
requirements for bid idempotency and locking, effective-close enforcement, close transactions,
RLS context, audit and transactional email intent. App, migrator and worker roles remain distinct; app and
worker roles must not own tables or bypass RLS. Never expose PostgreSQL publicly or place bid/close
decisions in the proxy, scheduler or application handler.

Design worker scheduling for the new system. Preserve the close worker's specified one-minute
cadence unless separately reviewed; define single-run/overlap behavior, startup and shutdown, retries, bounded work, restart behavior,
monitoring and role-specific credentials.
An unavailable close worker must not allow late bids, and overdue open lots must be visible as
finalizing. Email failure must leave committed auction state intact and produce a visible backlog.
Invoicing, payment collection, seller settlement and staggered scheduling are required for the first
release, but remain to be specified, implemented as needed, verified and accepted. The business collects payments externally and staff record them; the particular external payment
methods and detailed workflow remain open. Automatic payment capture remains excluded unless
separately approved. Keep a reviewed list of integrations and their fallback behavior; investigate the
historical SES 403 and verify email delivery in the new system.

### First-release scope and sequencing

On 2026-11-26 the product owner decided that invoicing, payment collection, seller settlement
and staggered scheduling are required in the first release. This is a scope decision, not approval
of a detailed design, evidence of implementation, or release acceptance. Payments are collected externally and recorded by staff; the detailed workflow remains open. Automatic payment capture remains excluded pending a separate decision.

Specify and review invoice calculations and corrections, externally collected payment handling and
reconciliation, and seller settlement and adjustments. Plan staggered scheduling early enough to
inform the bid/close protocol and capacity review. Both selected soft-close modes remain required.
First-client acceptance must cover these workflows and their operating, security, audit, failure
and recovery arrangements.

### Recovery and operations

Use encrypted, PostgreSQL-aware base backups and continuous WAL archiving to a private off-instance
location, with retention and access controls per client. Define and monitor archive freshness,
backup success, disk usage and restore readiness; never treat a container restart or an unverified
live EBS snapshot as a database backup. Rehearse a complete restore on a replacement instance,
including roles, RLS, audit and bid/close checks, before any real auction. A base backup plus WAL
requires an unbroken archive; test the entire recovery chain.

**Recovery and support direction accepted 2026-11-26:** Maintain encrypted, client-specific
off-instance backups, monitor backup and archive health, and rehearse a full restore before the
first real auction and regularly thereafter. Cover uploaded documents and the information needed
for invoicing, payment collection and seller settlement as well as auction data. Start planning for
30 days of verified recovery history; separately decide any longer legal, contractual or business
retention. A backup is not an archive. Confirm feasibility and cost before making a client commitment.

Name an incident owner and backup contact. The provider leads technical recovery and communicates
known facts and uncertainties to the client. State actual support availability and the procedure
when the operator is unavailable; do not promise round-the-clock support without the capacity to
provide it. When an interruption makes auction correctness uncertain, stop accepting bids or keep
the affected auction suspended. The client's authorized auctioneer decides whether to extend,
resume, reschedule or cancel under agreed auction terms; the provider carries out safe technical
steps. Before resumption, reconcile restored bids and outcomes against available evidence and review
notifications, invoices, payments and settlements for missing or duplicated external actions.
Record discrepancies and obtain appropriate client approval.

Include ordinary backup, monitoring and routine recovery in the service price. Agree in advance
how exceptional recovery and unusually large storage costs are charged. Final support hours,
responsibilities, retention, costs and recovery commitments require a client agreement before real
auctions; acceptance of this direction does not establish an implemented or tested service.

The owner accepted initial design targets of at most 15 minutes of committed data loss and four
hours from incident detection to technical restoration. These are targets to design and test, not
measured guarantees or client commitments. Client review and authorization of auction resumption
are separate. Rehearse full restore at least annually and after material backup or recovery changes;
the complete procedure, feasibility, cost and support commitments remain open. An instance, AZ or
volume failure can interrupt auctions and lose bids after the last recoverable WAL; no automatic
failover is assumed. Reconcile bids, outcomes and notifications before resumption. See the
[recorded critique interview decisions](Architecture.md#architecture-critique-interview-decisions---2026-11-30).

Monitor externally reachable application health, PostgreSQL, close/email worker execution,
finalizing lots, email backlog, disk, memory, CPU credits, backups, WAL age and certificate expiry.
Alerts must reach a named operator, and alert delivery must be tested. Define patching, image
pinning, application release, database migration, rollback/forward-fix, access review and tested
recovery runbooks. Use least privilege and avoid logging secrets, tokens, proof contents or
private document URLs. Assess security of the host, containers and supported administrative path.

### Capacity

Select instance size only after representative concurrent bidding, live updates, staggered closing
and backup load tests. Define realistic auction load and an operating envelope before release; do
not advertise capacity before measurement. Monitor resource pressure and plan increases as needed.

### Release gates

Before any client or real data: approve architecture and account/region, isolation, domains,
credentials, recovery targets and support ownership; review infrastructure, auth, role and worker
designs; complete authorization-sensitive and auction-critical tests; demonstrate clean installation,
backup/restore and upgrade; verify staff and bidder journeys and SES delivery; and load-test the chosen
size. All AWS commands remain user-operated unless explicitly authorized under AGENTS.md.

### Decisions still needed

Production region, domain onboarding, sender identity, detailed network and resource isolation,
recovery target feasibility, verification and client commitments, support availability, capacity,
monitoring, credential delivery, worker scheduling, deployment and SSE failure behavior require review. The account and separate client resources and
identity pools are already decided above. Inventory actual runtime dependencies for the new system
before deployment. The removed migrations, roles, workers and tests are historical, not a working
migration path or evidence of the new system's safeguards.

### Implementation planning

Consult [release readiness](release-readiness.md) for broader release checks. Obtain the applicable implementation and deployment approvals,
and use synthetic data until the release gates are met.

## Product and architecture decisions

This document records decisions confirmed during the first-release product-spec and architecture
critique interviews. They are not evidence of implementation, verification or release acceptance.
The versioned product spec synthesizes the product outcomes; detailed designs remain subject to
review.

### Auction editing - 2026-12-07

The owner directed that active staff may edit an auction after creation, including after publication.
This supersedes earlier decisions that fixed auction terms, buyer premium, deposit requirement
or time zone after publication. Record attributable changes. The current publication slice implements
editing of the auction fields it exposes; separate catalogue and schedule capabilities are not yet built.

### Staff and bidder access - 2026-12-07

The owner selected two account types: active staff have all staff privileges, and bidders can
access only their own permitted records. Staff authenticate individually and consequential
actions remain attributable.

### First-release database design - 2026-12-06

The owner approved the [first-release database design v0.6](Architecture.md#auctionpro-first-release-database-design)
as the direction for incremental implementation. Its physical reviews and verification gates
remain applicable. The proof cutoff edge, the SSE freshness alternative, sale-fact ratification
and the other decisions identified in the proposal remain open. This approval is not evidence of
implemented or verified behavior or release acceptance.

### Registration identity - 2026-12-06

The owner confirmed one stable registration per bidder and auction. When a bidder resubmits,
retain the same registration ID and preserve each resubmission and prior decision against it.
The first protected-read schema must enforce one registration per bidder and auction. The
submission and review workflows will implement the history when those slices are authorized.

### Bid replay access - 2026-12-03

- An active bidder retains access to their own historical bid decision when their auction
  registration is rejected, suspended or otherwise no longer eligible to bid. Permission to
  read that decision is distinct from permission to submit a new bid; account-level revocation
  still denies private access. Replays remain subject to current identity, ownership and other
  applicable access controls.
- An authorized replay read may finish when its protected authorization decision precedes an
  auction-specific access revocation. A read whose authorization snapshot follows the committed
  revocation is denied. The concrete database policy, snapshot boundary, global revocation
  coordination, privileges and lock graph remain subject to review and verification.

These decisions do not establish an implemented or verified protocol.

### Cost review - 2026-12-02

The owner removed the cost-review requirement from the first-release specification. Cost
estimation is not a prerequisite for provisioning; resource identification, cleanup, access and
the separate deployment approval remain required. This decision does not establish a price or
authorize AWS operations. Record actual charges when needed for operational or client agreements.

### Integration hostnames - 2026-12-02

The owner selected the CloudFront-provided hostname for the disconnected bidder frontend tracer
and `api.dreadlocksbycrochet.ca` for the future API on the EC2 server. The former proposed
frontend hostname `auctionpro.dreadlocksbycrochet.ca` is superseded. The first tracer remains
frontend-only; no API or EC2 deployment is authorized by this decision.

The API hostname is a temporary integration direction; its production use is not decided.
Before connecting an API, review HTTPS and trusted certificate issuance and renewal, cross-origin
access, host validation, DNS ownership and least-privilege changes and network controls.
Preserve the existing website and its DNS. The account, region, delivery design and provisioning
remain subject to review, and deployed AWS operations remain user-operated by default.

### Infrastructure as code - 2026-11-30

The owner selected AWS CDK for AuctionPro's version-controlled infrastructure as code. The CDK
language and implementation, bootstrap resources and permissions, stack boundaries, delivery
integration and environment design remain subject to review. This decision does not authorize
implementation, provisioning or deployed AWS operations.

### Frontend tracer hosting - 2026-11-30

The owner decided that the first deployed preview will be hosted on S3 through CloudFront from
the outset. The tracer must identify its deployed version and pass a safe smoke check. Deployment
design and provisioning remain subject to review; this decision does not authorize AWS operations.

### Auction-row locking direction - 2026-11-30

The owner reaffirmed auction-row locking as the accepted direction for coordinating operations
that change an auction's decision state. Such transactions serialize on that auction's row;
transactions for different auctions do not contend on that particular row. This direction favors
a clear correctness boundary while allowing concurrency between auctions.

Decision time remains the database wall clock sampled after the required locks and fresh state
checks. A request received before a deadline can be rejected if its decision occurs at or after
the effective deadline. The direction does not promise request arrival order.

The detailed lock graph, participating writers, replay and revocation coordination, worker
progress and concrete schema remain subject to review. The direction is not evidence of a safe
implementation or sufficient capacity. Agree workload and latency targets and verify correctness
and representative performance before acceptance. If measurements show the direction cannot
meet the agreed targets, present evidence and alternatives for review before changing it.

### Architecture critique interview decisions - 2026-11-30

The owner accepted the following decisions during the critique interview. They are requirements or
initial targets, not evidence of an implemented, reviewed or verified system. The interview ended
before all critique items were resolved; Q131 onward were not answered. Detailed transaction,
financial, security, deployment and live-update designs and release evidence remain open.

#### Bid and close behavior

- A committed business rejection and its bidder-facing reason are retained with the request identity.
  An authorized identical retry returns the original decision even if circumstances have changed;
  a new attempt uses a new key. Scope keys to the bidder within the installation: reuse for a
  different lot or amount conflicts. Concurrent identical requests wait for the first decision where
  practical; otherwise report that the outcome is being resolved. Retry rolled-back or uncertain
  requests safely. Reauthorize every replay, including after closing.
- Present the submitted amount, decision time, original decision and accepted bid reference where
  applicable separately from the current authorized lot snapshot. A replay can say an earlier bid was
  accepted while showing the bidder is now outbid or the lot is closed. A bid being processed must
  not be displayed as accepted or rejected before its outcome is known.
- Bidders enter a binding private proxy maximum. The visible price starts at the opening bid and
  increases only as competition requires, within the winner's maximum. Earlier accepted maximums
  have priority on equal maxima. Competing maximums must meet the displayed next required bid; a
  valid maximum can be accepted and immediately outbid. Show that outcome immediately. A bidder
  already at their winning-lot limit cannot place a new competing bid. A leader may raise their own
  maximum by any positive CAD amount; that alone does not raise the visible price.
- For an opening price of $100 and $10 increment: an initial $150 maximum leads at $100; against
  a $150 maximum a $200 maximum leads at $160; against $155 it leads at $165. With a current price
  of $140, increment $10 and leader maximum $155, a $160 challenger leads at $160, while a $150
  challenger loses with the leader at $155. These examples do not replace the still-needed complete
  increment and proxy algorithm. Retain enough history to explain the price and leader; reveal
  maximums only to their bidder and appropriately authorized staff. Public history omits identities
  and maximums. Show opening and increment rules and confirm lot, binding maximum and CAD before
  submission.
- Qualifying accepted bids, including a leader's self-raise or a bid immediately outbid, can
  extend the close when the decision time falls in the configured window and the cap permits,
  subject to the calculated-deadline rule below. Rejections
  do not extend it. Suspending future bidding permission does not silently erase an accepted bid;
  any exception needs a separately specified process. Withdrawal stops proxy bidding and updates
  the affected leading count transactionally. A committed limit increase applies to subsequent
  coordinated decisions.
- At the effective deadline, including a shared group's deadline, stop accepting bids and show
  finalizing until each outcome commits. Closing uses fresh locked state after candidate selection;
  a postponement must be decided while the lot or group is still open. Process due work in a
  predictable order with independent lot commits where compatible with shared-group rules. Overlap
  and retries must not duplicate outcomes. Show overdue work, waiting time and last failure to staff,
  and alert on prolonged finalizing; thresholds and worker design remain open.
- Capture bid decision time from the database wall clock after required locks, not the transaction
  start time. Coordinate bids, closing, withdrawal, postponement, eligibility and limit changes
  through a reviewed lock graph. Test representative contention and the agreed auction-row locking
  direction. A protected mutation already past its authorization decision may finish before
  revocation completes; subsequent private requests are denied. Handle database concurrency aborts
  with bounded safe retry and preserve uncertain outcomes. Required audit commits with the business
  change; email remains outside it.

#### Recovery, security and operations

- Design initially for at most 15 minutes of committed data loss and four hours from incident
  detection to technical restoration on a replacement instance. These are test targets, not
  guarantees or client commitments; client review and authorization to resume are separate.
  Confirm feasibility, cost and actual support arrangements before real auctions.
- Require a full replacement-instance restore rehearsal before a real auction, at least annually
  thereafter and after material backup or recovery changes. Record timing, failures and follow-up.
  In a synthetic environment verify configuration, access, roles, RLS, audit and representative
  authorization, bid and close behavior, along with notification reconciliation. Monitor backup and
  WAL health; alert on failure and identify degraded recovery protection.
- The provider communicates confirmed impact and uncertainties to designated client contacts,
  preserves relevant evidence safely where practical, and records the recovery point and suspected
  loss interval. Suspend affected auctions where correctness is uncertain, reconcile bids, outcomes
  and notifications against available evidence, and do not silently recreate missing bids. Where an
  outcome cannot be established, keep the affected lot suspended pending an authorized, audited
  exception process. The client's authorized representative decides whether affected auctions
  resume after reviewing the findings; record that decision and notify bidders of revised schedules
  and required actions. Document primary and backup contacts. Review possible duplicate or missing
  emails before resuming delivery.
- Review and test resource limits and scheduling to protect bidding and PostgreSQL from backup and
  email load. Establish a measured per-installation capacity envelope including concurrent bidders,
  bid rate, auction size, background work, SSE connections and reconnect surges. Assign critical
  alerts to responsible roles, delivery routes and escalation paths and exercise them. Reproduce
  installation infrastructure from reviewed version-controlled definitions, and block incompatible
  partial deployments with a reviewed recovery or forward-fix process.
- Treat shared-account administration as a common control point. Require restricted access, MFA,
  audit and access review; test isolation between installations for application and operational
  access to databases, private documents, secrets and backups. Design and test actual network paths,
  TLS, exposure, request limits, timeouts, abuse monitoring and process credential access. Validate
  trusted hosts and trust forwarding headers only from configured proxies; test spoofing. Do not
  select a business by host. Review effective application, worker, deployment and operator privileges,
  including database functions and direct access. Use transaction-local trusted context and test
  reset on commit and rollback. Closing workers receive only the access their work requires.
- Keep authenticated API responses and SSE out of shared caches. Design and test stream buffering,
  timeouts and reconnect behavior. Review SSE authentication compatible with tab-memory sessions,
  without placing long-lived credentials in URLs. Check per-client service quotas and domain and
  certificate requirements before provisioning. The direct EC2 API without WAF remains agreed.

#### Live updates

- Use SSE as refresh hints and authorized HTTP snapshots as authoritative state. A checkpoint must
  evidence that relevant earlier committed changes have been handled; a heartbeat alone cannot do
  so. Handle snapshot/hint races, stalled dispatch, restart, reconnect, backgrounded tabs and slow
  clients. When freshness cannot be established, show potentially stale state and disable bidding
  until a fresh snapshot and renewed delivery evidence; browsing may remain available. Scope stale
  state to affected audiences only when reliably known. Disconnect slow streams rather than permit
  unbounded backlogs. End private stream access when the applicable session or permissions expire
  or are revoked; define and test the detection delay.
- If a narrower affected scope cannot be established reliably, disable bidding across the affected
  bidding view. When freshness is lost while a bid is being processed, allow the bidder to see or
  recover its authorized authoritative decision; keep new bids disabled until freshness returns.
- Test initially for changes to appear within two seconds from commit under the tested capacity
  envelope and for freshness evidence to expire after eight seconds. These are test targets, not
  measured guarantees; the existing two-second checkpoint interval is a separate target. Prove
  races, stalled delivery, restart, recovery and representative load before relying on the protocol.
  If the design cannot meet its requirements, return alternatives for review.
- Treat the eight-second expiry as a target for recent delivery evidence, not a promise that a
  suspended browser will visibly change on time. Check freshness on resume and immediately before
  submitting a new bid; if it cannot be established, disable bidding and recover with a fresh
  snapshot and renewed evidence. Determine and verify actual timing, browser behavior and capacity
  during implementation and release checks.

#### Currency and finance

- First release supports CAD only. Choose and disclose currency before publication, keep it fixed,
  and explicitly record and display CAD. Store and calculate amounts exactly, accept at most two
  decimal places, and round calculations to the nearest cent, with exact half cents away from zero.
  Calculate buyer premium and seller commission per sold lot, round each to cents, then sum.
  Financial records retain source amounts, rates, rounding and line amounts needed to reproduce
  totals. Issued and finalized documents do not silently change when source records change.
- Staff review invoice lots, premiums, taxes, charges, instructions, due date and
  total before issuance. Staff-entered taxes and charges have descriptions and separate lines. An
  issued invoice remains available if its email fails; the failure is visible for follow-up.
- Correct payment records through separate attributable entries, retaining the original, actual payment date, entry time and actor. Financial access restrictions also apply to exports, audit views and documents.
- Recheck lot eligibility and absence from another finalized settlement when finalizing a draft;
  conflicting concurrent invoice or settlement actions must not both succeed. A later buyer-payment
  correction or refund flags the related finalized settlement for finance review and does not
  automatically change it. Detailed financial reconciliation mechanics remain open.

### First-client acceptance and sellers

- First-client acceptance should cover a complete timed auction from setup through bidder
  participation, recorded outcomes, invoicing, payment handling and seller settlement. It includes
  staff exception handling and provider operations and recovery. Detailed acceptance scenarios and
  evidence remain to be specified.
- An auction can contain lots from multiple sellers; the auction business settles with each seller.
  The detailed settlement workflow remains to be specified.
- For first release, the auction business collects payments outside AuctionPro; staff record and
  reconcile them in the application. The detailed workflow remains to be specified. Automatic
  payment capture remains out of scope.
- First-release seller settlements allow the auction business to deduct commission from seller
  proceeds. The calculation, taxes and adjustments remain to be specified.

### Soft-close configuration

- An auctioneer may set an optional maximum number of extensions before bidding opens. After the
  limit is reached, otherwise valid bids can still be accepted before the deadline, but they no
  longer extend it. Without a limit, qualifying bids can continue to extend the deadline.
- For shared closing, qualifying extensions count against the shared deadline's limit. For
  individual closing, each lot has its own count against the configured limit.
- The closing mode, trigger window, extension duration and extension limit are auction settings
  that active staff may edit. Their implementation remains future work.
- The extension duration must be at least as long as the trigger window; configurations that do
  not meet this requirement are rejected.
- A qualifying bid decision at or after the start of the trigger window and before the effective
  deadline calculates a candidate deadline as decision time plus extension duration. If the cap
  permits and the candidate is later than the current deadline, advance to the candidate and
  increment the applicable count once. If the candidate equals the current deadline, leave both
  the deadline and count unchanged. In particular, this equality can occur at the inclusive
  window start when duration equals the window.
- An ordinary postponement changes the applicable deadline without consuming or resetting its
  existing extension count.
- A configured extension cap is a positive whole number; an omitted cap means unlimited
  extensions.
- Both the trigger window and extension duration must be greater than zero.

These decisions add detail to the agreed shared and individual closing directions in the
[auction rules](Architecture.md#auction-rules-contract). The detailed interaction with staggered
scheduling, implementation and verification remain open except as decided below.

### Staggered scheduling and shared closing

- Shared closing supports staggered groups of lots. Each group has its own shared deadline;
  a qualifying bid extends the deadline for all open lots in that group, not other groups.
- Extensions can cause groups to overlap or finish in a different order. Preserving gaps between
  groups is not an approved shared-closing rule.
- After bidding opens, staff may postpone an open lot's deadline or a
  shared-close group's deadline. They must provide a reason; record who made the change and show
  the new deadline promptly to bidders. Ordinary schedule edits cannot shorten a deadline or
  reopen a lot whose deadline has passed. Exceptional intervention remains to be specified.
- Assign lots to shared-close groups before bidding opens. Ordinary schedule edits cannot move
  lots between groups after bidding opens; exceptional intervention remains to be specified.
- Auctioneers can order lots and generate a staggered schedule from a starting deadline and
  interval. Individual deadlines or shared-group assignments can be adjusted before bidding
  opens. Show the resulting deadline for each lot before publication and to bidders afterward.
- In shared-close schedule generation, an auctioneer can specify a number of consecutive ordered
  lots per group and adjust group assignments before bidding opens. Before applying a regenerated
  schedule, present its deadline and group-assignment changes for staff review and confirmation;
  regeneration can replace prior manual edits only after that confirmation.
- If the chosen group size does not divide the lot count, put the remaining consecutive lots in
  a final smaller group. The generated stagger interval must be greater than zero.
- Before bidding opens, staff may manually assign the same deadline to different individual lots
  or shared-close groups. This does not change the positive generated-interval rule.
- Each auction has a named time zone for schedule entry and display. Store and compare deadlines
  as unambiguous instants, show the zone to staff and bidders, and require staff to resolve an
  ambiguous local time at a daylight-saving transition before applying the schedule.
- Reject nonexistent local times, such as those skipped by a daylight-saving transition, and ask
  staff to choose a valid time. Generated stagger intervals represent elapsed time across clock
  changes. Every lot deadline must be later than bidding start; before a pre-opening postponement
  of the start that would violate this, staff must first adjust the affected deadlines.
- A lot added after publication must have a valid deadline and, in shared-close mode, exactly one
  group before it becomes visible to bidders. Before bidding opens, moving a lot to another shared
  group gives it the destination group's deadline.
- A generated shared-group size is a positive whole number. Staff may edit the auction time zone
  after publication. Reject confirmation
  of a regenerated schedule if the underlying schedule changed since its preview; require a fresh
  review. Show bidders a postponement's reason and revised deadline; audit the actor and change.
  Withdrawal of a lot does not change its shared group's deadline or extension count for other
  open lots.
- In a generated schedule, the starting deadline applies to the first individual lot or shared
  group; add the selected interval for each subsequent lot or group. For a published schedule
  edited before bidding opens, show bidders updated deadlines and a visible change notice, and
  audit the staff action. Notification delivery requirements need separate review.
- Scheduling details, intervention, implementation and verification remain open. This decision
  does not establish that the behavior is implemented or accepted for release.

### Invoicing and payment records

- The owner approved the [invoice and financial-logbook direction](Architecture.md#invoicing-and-external-payment-records): use signed entries with attributable history; reverse both sides of a deposit application together, and handle a wrong-invoice payment as two linked steps. Reasoned corrections and reversals are exempt from the ordinary held-deposit limit. Retain action request keys for the life of their accounts. Settlement workflows remain for #17; this design is not implemented or verified.

- Once all lots in an auction have final outcomes or are withdrawn, staff may prepare one draft
  invoice per winning bidder covering that bidder's won lots. Staff review and issue the invoice;
  issuing it does not collect payment automatically.
- Staff may record multiple external payments against an invoice, including
  amount, date, method and a reference where available. Show the amount paid and balance due and
  retain an attributable history of corrections. Detailed financial workflows remain open.
- Support an auction-level buyer's premium percentage, shown separately on the invoice. Authorized
  staff enter and review applicable tax and other charges as separate lines before issuing; the
  application does not determine tax law or tax rates.
- Set the buyer's premium before publication; staff may edit it afterward. Publish the
  percentage and the auction business's description of applicable taxes and other buyer charges
  with the auction details and terms.
- Do not automatically apply a registration deposit to an invoice. Authorized staff record an
  externally held deposit as an invoice payment when applied, or record its external return when
  refunded. Keep registration proof distinct from the later financial action.
- When preparing an invoice, a staff member sets its due date and chooses or
  enters the auction business's external payment instructions. Show both on the issued invoice.
- Record a payment correction or externally performed refund as a separate, attributable entry
  with a reason. Preserve the original payment, update the outstanding balance and make the
  change visible to staff.
- Record actual external payments even when they exceed the invoice balance; show the resulting
  credit separately from the amount due. Do not automatically apply or refund the credit. Staff
  record external refunds or corrections with a reason.
- A bidder can see their issued invoice, recorded payments, remaining balance and any recorded
  refund or credit. Staff can see the corresponding full records; other bidders cannot.
- After an auction ends, show staff bidders with recorded deposits and no winning lots for external
  return and recording. Do not automatically return money or treat accepted proof as a refund.
- If a buyer payment is corrected or refunded after the associated seller settlement is finalized,
  show the affected invoice and settlement to staff for follow-up. Do not silently change
  the finalized settlement or automatically recover money; use the auditable correction workflow.
- On issuance, make the invoice available to the winning bidder in the application and send an
  email notification with the amount, due date and auction business's payment instructions.
  Email failure does not undo issuance and is visible for follow-up.
- Show overdue invoices to authorized staff for follow-up. Passing the due date does not
  automatically cancel the sale, transfer the lot or alter its recorded outcome. Staff handle
  the situation through a separately specified, auditable exception workflow.

### Seller settlement

- Staff manually select eligible lots for each settlement from a view showing those lots and their amounts. Staff download the finalized statement and provide it to the seller externally. Staff record multiple external seller payments against the finalized settlement, with the remaining balance and separate attributable correction entries. The owner accepted the [settlement design proposal](Architecture.md#seller-settlement) with its remaining decisions and verification blockers; it is not implemented or verified.

- Staff may prepare a seller settlement for sold lots whose buyer invoices are fully paid. Show
  sale proceeds and commission separately and record the eventual payment to the seller as an
  external action. Leave lots on unpaid invoices for a later settlement. Calculation, taxes,
  adjustments and the detailed workflow remain open.
- Authorized staff may set a commission percentage per seller in an auction. Calculate it from
  that seller's sold lot prices, show it on the draft settlement, and preserve the rate used when
  finalizing the settlement.
- Authorized staff may add described positive or negative adjustments to a draft settlement,
  with applicable tax as a separate line. Show the resulting amount due before finalization and
  retain the details in settlement history.
- Authorized staff can produce a statement for each finalized settlement and provide it to the
  seller outside AuctionPro. It shows included lots, sale proceeds, commission, adjustments and
  the amount due; a seller portal remains out of scope.
- Staff may record multiple external payments against a finalized settlement,
  including amount, date, method and a reference where available. Show the amount paid and balance
  outstanding, with attributable correction history.
- A seller may have multiple settlements in an auction, each containing selected eligible lots.
  A lot cannot appear in more than one finalized settlement except through the separately
  specified correction process.
- Record the agreed commission rate before finalizing a seller's first auction settlement. Show
  the rate and calculation on draft settlements and seller statements. Later settlements use the
  then-agreed rate; finalized settlements retain the rate actually used.
- Maintain reusable seller records with contact details and assign each lot to one seller. Keep
  seller contact and settlement information available to active staff; sellers do not get
  portal accounts in the first release.

### Financial exports

- Staff may export invoice, payment and seller-settlement records for
  reconciliation. Apply the same access restrictions as the application and retain traceability
  to source records.

### Staff access

- Active staff have all staff privileges, including auction administration, registration and proof review, financial operations and staff account management. Bidders access only their own permitted records. Individual authentication, current account status and attributable audit remain required.

### Bidder eligibility

- When unable to participate, a bidder sees the requirements still to be satisfied and the next
  action they can take, such as accepting terms, submitting proof or waiting for staff approval.
  Private staff notes and review details are not shown to the bidder.
- When staff approve or reject an auction registration, the bidder sees the decision in the
  application and receives an email. The email does not include private staff notes.
- Staff must provide a short bidder-facing reason when rejecting a registration. Show that reason
  in the application and decision email, separately from private staff notes.
- A bidder whose registration is rejected may correct the issue and resubmit while registration is
  open. Keep the same registration and retain the earlier decision in its audit history. See
  [registration identity](#registration-identity---2026-12-06).
- Bidders may register and submit corrections after bidding opens. They may participate only
  after meeting all requirements and receiving approval.
- The auctioneer may set an optional registration deadline before the auction closes. Without a
  configured deadline, registration remains open during bidding.
- The registration deadline applies to new submissions and resubmissions. Staff may still approve
  or reject registrations submitted before it. Bidders see the deadline before registering and,
  when registration is closed, see that state rather than a form they cannot submit.
- Without a configured registration deadline, registration remains open until the last open lot
  reaches its effective deadline. Staff may review submissions made before registration closed;
  approval does not reopen a closed lot.
- An email failure does not reverse a recorded registration decision. Make the failure visible for
  staff or provider follow-up.
- An auctioneer may extend the registration deadline after bidding opens. Show the updated deadline
  to bidders and record who changed it.
- Bidders must explicitly accept the auction's terms before becoming eligible to bid. Record the
  version accepted and when.
- An auction may require no deposit; do not request deposit proof for such an auction.
- A bidder can see their winning-lot limit and the number of lots they currently lead or have won,
  using current authoritative state.
- After submitting a registration, a bidder sees a pending-review state while awaiting staff review.
- The auctioneer sets any required deposit amount per auction; bidders can see it before registering.
  Authorized staff manually record whether submitted proof is accepted, with the decision attributed
  to the staff member. Automatic deposit verification remains out of scope.
- Set the deposit requirement and amount before publication; staff may edit them afterward.
  An exception affecting an individual bidder requires an explicit, audited staff decision.
- Authorized staff may raise a winning-lot limit at any time. Ordinary changes cannot reduce it
  below the number of lots the bidder currently leads or has won. Require a reason and audit
  every limit change.
- Staff provide a bidder-facing reason when rejecting proof, separate from private notes. A bidder
  may submit replacement proof for review; retain the earlier review in the audit history.
- Bidders can read the auction terms before explicitly accepting them; registration alone does not
  constitute acceptance.

### Bidding and outcomes

- The lot page shows the current bid, the next required bid and the applicable deadline.
- A bidder sees whether a submitted bid was accepted or rejected, with an understandable reason and
  available next action for a rejection. Current leading status uses authoritative lot information.
- An accepted bid is binding. Bidders may raise their own proxy maximum before the lot closes, but
  cannot retract an accepted bid or lower a maximum through the ordinary bidder interface. Staff
  exceptions require a separately specified, auditable process.
- Staff may withdraw an open lot, including one with bids. Show it as
  withdrawn, notify affected bidders by email and do not automatically award it. Record the
  withdrawal and its effect on winning-lot counts together.
- Bidders can see whether a closed lot was sold or passed after the outcome is recorded. A winner
  sees the outcome in the application and receives an email; delivery remains separate from the
  closing transaction.
- Published auctions and lots are publicly browsable, with auction details, dates, terms and
  registration requirements, and lot descriptions, photos, current bids and deadlines. Drafts are
  hidden. Visitors sign in to register or bid; bids are accepted only after bidding starts.
- Staff can create and edit drafts and explicitly publish auctions.
- Staff may add lots after publication but before bidding opens. Adding
  lots once bidding has opened requires a separately specified exception process.
- Before bidding begins, staff may postpone a published auction's bidding
  start time with a reason and audit record; show the updated time to bidders. Ordinary edits
  cannot move the published start time earlier.
- Staff may cancel a published auction before bidding opens, with a reason
  and audit record. Show the cancellation publicly and notify registered bidders. Cancellation
  after bidding opens requires a separately specified exception process covering bids and deposits.
- Staff may publish collection location, dates and instructions with the auction. Include those
  instructions or a link with the winner's issued invoice; arranging collection remains outside
  the application.
- Staff may correct a published lot's description and photos; record the
  change and make the correction visible to bidders. Once bidding opens, ordinary edits cannot
  change the opening bid or minimum increment. Material changes that would make existing bids
  unfair require a separately specified exception process.
- Bidders confirm their bid amount before submission, can see their own bid history and results,
  and see when they are outbid. Other bidders' names and contact details remain private. Outbid
  notifications are sent by email separately from the bid transaction. Current deadlines are
  displayed after soft-close extensions.
- Staff can see auction status, lots and bidding activity, registration
  and proof review queues, sold and passed outcomes, and consequential audit history. Failed
  notification deliveries are visible for staff or provider follow-up.

### Access, sessions and audit

- Current identity and active account status govern private operations. Active staff have all staff privileges; bidders access their own permitted records.
- Following completed revocation, deny subsequent private requests. A mutation that has passed its
  protected authorization decision point may finish before revocation completes; an existing read
  or issued proof link may continue until it finishes or expires. Link lifetime, storage revocation
  and security review remain open.
- Staff and bidders use separate Cognito sign-in. Browser credentials are held in tab memory, with
  a five-minute access-token lifetime, a 15-minute ID-token lifetime and an eight-hour rotating refresh lifetime. The five-minute access-token direction supersedes the earlier 15-minute access-token choice. Reload or tab
  closure requires sign-in again. Sign-out clears the tab and attempts remote revocation; offline
  verification may not detect Cognito-only revocation until access-token expiry. This direction has
  not been implemented or accepted for release; detailed session implementation remains open.
- Consequential business changes and their required audit and related effects succeed or fail
  together. Audit records include actor, time and relevant resources, with appropriate before/after
  state; ordinary users and workers cannot silently rewrite or delete history.
- Audit views use explicit action-specific, action-appropriate fields, including in exports and alternate
  paths. Unknown actions expose only reviewed common fields. Proof contents, private links, staff
  notes, free-text reasons and email contents are not exposed merely because they are attached to an
  event. Authorized proof viewing and review are audited without recording document contents or links.
  Event-level fields, denial categories, retention and exceptional corrections remain open.
- Reauthorize bid replays; return the original result without repeating effects, and reject a changed
  request. Denied replay must not reveal or overwrite the stored result.
