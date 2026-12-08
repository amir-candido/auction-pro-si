# Code architecture

Status: adopted by the owner on 2026-12-07. The protected registration read and auction
publication code use the structure described below. Other capabilities follow this direction
when implemented; their presence here does not imply they are built or verified. Feature contracts
remain authoritative. Simplicity and maintainability are the primary goals: prefer less code when
it preserves the required behavior, safety and clarity.

## API

### Shape and responsibilities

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

The [database and authorization](database-and-rls.md), [bid](bid-transaction.md),
[closing](lot-closing.md) and [auction rules](auction-rules.md) contracts govern their respective
details. Maintain separate staff and bidder authentication, current database-backed permissions,
bidder ownership, RLS, restricted roles and transaction-local identity. Follow the applicable
review and stop conditions in [AGENTS.md](../../AGENTS.md).

### Modules and code placement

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

### Implemented API structure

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

### Verification

Test behavior at meaningful interfaces. Use API tests for request and response behavior, real
PostgreSQL and runtime roles for permissions and transaction behavior, concurrency tests for
competing auction operations, and worker and end-to-end tests where applicable. Keep tests for
critical safeguards and use synthetic data. Favor tests that remain useful if internal code is
reorganized. Feature-specific acceptance criteria and the testing requirements in AGENTS.md
remain authoritative; implementation, local verification and release acceptance are distinct.
The [publication verification record](../evidence/create-and-publish-an-auction/local-verification-2026-12-07.md)
reports the refactor's local checks and remaining browser and deployed verification.

### Database capability navigation

The [publication database contract](../../apps/api/db-reference/publication-contract.md) describes operations, lifecycle rules, security and tests. The [generated database reference](../../apps/api/db-reference/README.md) shows the current migrated application schema; ordered migrations remain deployment history.

### Publication HTTP contract direction

Accepted by the owner on 2026-12-07. Publication exposes distinct staff read, editable save,
public read and publish request shapes. HTTP requests are parsed from unknown input; saves are
full replacements with explicit nullable editable fields and a version precondition. Unknown and
missing fields are rejected. Staff and public queries project only intentionally exposed columns.
Wire types and field semantics are documented with the capability, and the UI constructs a save
request explicitly. HTTP and database interfaces are the agreed behavioral test seams.
PostgreSQL remains authoritative for authorization, lifecycle decisions, locking and atomic audit;
edge validation does not replace database safeguards. Coordinate client and server changes and
review compatibility before deploying to independently updated consumers.

The [publication HTTP interface](../../apps/api/src/publication/README.md) records the concrete
wire shapes, validation, compatibility and test boundaries. Shared TypeScript types describe the
wire contract; HTTP tests check the actual query and serialization results.

### Publication as a blueprint

Use the [publication HTTP interface](../../apps/api/src/publication/README.md) as a blueprint for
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

## Staff application architecture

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

## Bidder application architecture

The bidder application in `apps/bidder-web/` includes a public publication view at `/published`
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

The owner reports the publication browser journey verified; its detailed exercise record remains
to be captured. Deployed verification is separate. This section describes the current view and
general direction, not completed bidder authentication, registration or bidding integration.
