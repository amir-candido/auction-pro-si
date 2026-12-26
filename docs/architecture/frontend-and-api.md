# Frontend And Api

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

### Frontend

#### Staff application architecture

The local staff settings screen persists auctioneer identity, contact, pickup and time-zone fields
through active-staff authenticated operations with transactional PostgreSQL audit. Staff can save a regional default currency with two decimal places; changing it clears monetary defaults. New auctions capture that currency, and existing auctions retain theirs. New auction forms prefill the saved time zone, premium, terms, deposit, bid increment and collection location; staff can edit them. Public consumption of business settings and applying soft-close defaults are separate; logo upload scope remains to be resolved.

Auction staff set an opening-bid and fixed-increment default for new auctions. The new draft lot
form starts with those values and staff may edit them before or after creating the lot.
Existing auctions with no defaults remain accessible but require both defaults before creating
another lot. The auction row lock serializes default changes with lot creation.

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

The bidder application in `apps/bidder-web/` includes an auctions module in `src/auctions/` with a public view at `/auctions`
that reads the publication HTTP interface and uses the shared public wire type. Its catalogue,
registration and bidding flows elsewhere are sample-data simulations, not connected auction
operations. The [bidder README](../../apps/bidder-web/README.md) describes local use.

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
record](../../infrastructure/frontend/bidder-web/README.md) and [verification](../Verification.md#synthetic-preview-tracer).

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

The [database and authorization](database.md#database-and-authorization-contract), [bid](bidding-and-closing.md#bid-transaction-contract),
[closing](bidding-and-closing.md#lot-closing-contract) and [auction rules](bidding-and-closing.md#auction-rules-contract) contracts govern their respective
details. Maintain separate staff and bidder authentication, current database-backed permissions,
bidder ownership, RLS, restricted roles and transaction-local identity. Follow the applicable
review and stop conditions in [AGENTS.md](../../AGENTS.md).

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
| `src/auctions/routes.ts`, `src/auctions/queries.ts` | Handle staff and public auction HTTP requests and the associated database calls. Staff writes invoke database functions; public reads use the restricted public database role. |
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
The [publication verification record](../Verification.md#auction-publication)
reports the refactor's local checks and remaining browser and deployed verification.

##### Database capability navigation

The [publication database contract](../../apps/api/db-reference/publication-contract.md) describes operations, lifecycle rules, security and tests. The [generated database reference](../../apps/api/db-reference/README.md) shows the current migrated application schema; ordered migrations remain deployment history.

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

The [auction HTTP interface](../../apps/api/src/auctions/README.md) records the concrete
wire shapes, validation, compatibility and test boundaries. Shared TypeScript types describe the
wire contract; HTTP tests check the actual query and serialization results.

##### Auctions as a blueprint

Use the [auction HTTP interface](../../apps/api/src/auctions/README.md) as a blueprint for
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

The local publication slice also accepts an optional description, auction closing time, collection
location and collection instructions and displays supplied values publicly. When both start and
close are supplied, close must be later. The closing time is not yet connected to lot visibility,
bidding or closing; see the accepted [scheduling contract](scheduling.md).

The staff auction editor can copy soft-close window, duration and optional cap defaults into a
new auction and save overrides with audit. These are stored configuration, not enforced auction
rules: bidding and closing are not implemented. Existing auctions keep their saved values when
business defaults change. Ordinary saves cannot change those settings or the start time after a
published auction opens. See the [HTTP contract](../../apps/api/src/auctions/README.md) and
[verification record](../evidence/auction-soft-close-settings/local-verification.md).

An active staff member can save an incomplete draft and explicitly publish an auction; drafts are
private. Publication requires a title, future bidding start, named time zone, terms, an auction currency, buyer
premium and an explicit deposit requirement. An auction may be published without lots; visitors
see its published details and an empty catalogue. Catalogue, schedules, registration and bidding
are separate capabilities. Staff may edit auction details after creation, including published terms,
premium, deposit requirement and time zone, with attribution and retained terms history.
Active staff may permanently delete a saved, never-published draft, its lots, photos, registrations
and related auction and lot audit history after confirmation. The operation checks the current
version; published auctions cannot use it. Image file cleanup follows commit on a best-effort basis.

The publication transaction checks current staff activity and permissions, locks the acting account
then auction, rereads state and decision time, validates publication requirements and rejects stale
versions. Publication and attributable PostgreSQL audit commit together; runtime roles cannot
modify audit history directly. Public reads expose only published projections. The API and database
slice and staff and public screens were locally exercised with synthetic data; deployed identity,
proxy and full audit tamper resistance remain separate checks. The owner reports the browser journey
verified, but its detailed exercise record has not been supplied.


