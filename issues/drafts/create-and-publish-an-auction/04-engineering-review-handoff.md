# Engineering review handoff: local auction publication

**Updated owner direction:** Staff can edit an auction after creation, including after publication.
This supersedes the earlier fixed-after-publication decision. Migration 004 and the staff form
implement editing for the current auction fields; catalogue and schedule interfaces are separate.

**Status:** Review requested for an uncommitted local implementation, 2026-12-07. The automated
checks listed below passed on this working tree. The browser journey and deployment checks remain
open. This document describes the implementation for independent scrutiny; it is not an approval,
release acceptance, or a claim that every safeguard has been proven.

## Context and intended outcome

AuctionPro is a timed-auction application with one installation and PostgreSQL database per client.
The API and database are being rebuilt. This slice lets an active staff member create an incomplete
auction draft, save details and explicitly publish it; visitors can discover the published auction,
its terms and requirements, and see an empty catalogue. Drafts are private. Lots, scheduling,
registration and bidding are separate work. Use only synthetic data for development and testing.

The owner accepted the product direction in [01-publication-spec.md](01-publication-spec.md),
the breakdown in [02-issue-breakdown.md](02-issue-breakdown.md), and local implementation. The
owner also chose two account types: every active staff member has all staff privileges; bidders
access their own permitted records. There are no separate staff permission levels in this slice.
Cognito establishes identity; current database account activity and staff membership determine
access. Staff and bidder Cognito pools remain separate.

Publishing requires a title, future bidding start, named time zone, terms, CAD, buyer premium and
an explicit deposit requirement. Publication may occur without lots. Staff may edit published
terms, premium, deposit requirement and time zone. The owner selected a
transactional PostgreSQL audit for this local slice; full release-level tamper resistance remains
unverified. Relevant constraints are in [AGENTS.md](../../../AGENTS.md), the
[first-release spec](../../../specs/001-first-release/spec.md), and the
[database and authorization contract](../../../docs/architecture/database-and-rls.md).

## Implementation and rationale

**Database and access.** Migration 002 introduces `staff_account`, associated with the existing
shared account and verified-identity tables, and an independent `staff_runtime` login. Migration
003 expands the existing auction table and introduces `public_read` and `publication_audit`.
The public role receives a column projection under forced row-level security (RLS), with a policy
that permits only published rows. Active staff can read auctions, including drafts. The runtime
roles do not own protected tables or receive direct auction or audit writes.

Draft creation, draft save and publication use fixed `SECURITY DEFINER` functions owned by the
non-login `auction_owner`. They have fixed search paths, and the relevant tables have forced RLS
and owner policies tied to the transaction-local verified identity and active staff membership.
Public execution is revoked. This design is intended to keep write rules and audit within the
database transaction while withholding direct table writes from the staff login. Please examine
function ownership, effective grants (including PUBLIC and memberships), RLS policy interaction,
search paths and direct SQL access as a unit. The trusted API sets provider, issuer and subject
with transaction-local settings; as in the existing registration slice, someone who can issue
arbitrary SQL as the runtime login can assert a different identity. The runtime credential is
therefore a trusted application boundary, not an end-user identity boundary.

**Transactions and data.** Each write function locks the active acting account before the auction.
Draft updates use a version precondition; publication locks the auction, checks draft status and
version, and validates the required fields and future start against `clock_timestamp()` after the
lock. Publication writes status, terms version, timestamp and an attributed audit event in the
same transaction. Save targets drafts and published auctions. When published terms change, the prior
terms and version are retained in the audit event. Audit events include actor, auction, action
and time; runtime logins cannot directly modify audit history. Draft times require an explicit
offset and buyer premium accepts at most four decimal places. A required deposit is represented
by an amount in CAD cents; no-deposit is explicit.

**API and runtime.** The API has separately configured staff and public database pools and a
staff Cognito issuer and client ID. Staff requests verify an access token and establish transaction-
local context; pooled connections are discarded on errors or contaminated identity context.
Startup checks role attributes, membership, protected-table ownership and forced RLS, selected
effective privileges and function ownership. The endpoints are `GET/POST /staff/auctions`,
`PUT /staff/auctions/:id`, `POST /staff/auctions/:id/publish`, and public `GET /auctions` and
`GET /auctions/:id`. Stale versions return 409; invalid publication details return 400. The
publication configuration is optional as a group so the existing bidder-read slice can still run.

**Screens and local exercise.** The Cloudscape staff screen is at `/publication`; it signs in
through Cognito authorization code with PKCE, holds the access token in memory, lists auctions,
and creates, saves and publishes drafts. The public screen is at `/published`. Build flags can
select these at the respective app roots. Vite proxies `/api` to the local API. A synthetic,
loopback-only browser harness uses the disposable test database and a fake identity provider.
See [API setup and harness instructions](../../../apps/api/README.md#auction-publication).

## Files to request and inspect

All files are in the working tree; the implementation has not been committed. Other unrelated
pre-existing edits are present, so do not assume `git diff` alone isolates this slice. Untracked
files are absent from ordinary `git diff` and must be included explicitly when sharing.

Implementation and tests created for the slice:

- [002_staff_access.sql](../../../apps/api/migrations/002_staff_access.sql),
  [003_publication.sql](../../../apps/api/migrations/003_publication.sql), and
  [004_edit_published_auction.sql](../../../apps/api/migrations/004_edit_published_auction.sql): staff membership,
  policies, functions, auction fields and transactional audit.
- [publication/routes.ts](../../../apps/api/src/publication/routes.ts): public and staff HTTP
  routes, staff token validation and transaction context handling.
- [staff-access.test.ts](../../../apps/api/tests/staff-access.test.ts) and
  [browser-harness.ts](../../../apps/api/tests/browser-harness.ts): synthetic database, API,
  concurrency and manual browser exercise support.
- [publication.tsx](../../../apps/staff-web/src/publication.tsx) and
  [published.tsx](../../../apps/bidder-web/src/ui/published.tsx): staff and public screens.

Existing implementation files modified for the slice:

- [role-provisioning.sql](../../../apps/api/role-provisioning.sql),
  [db/migrate.ts](../../../apps/api/src/db/migrate.ts), [app.ts](../../../apps/api/src/app.ts),
  [config.ts](../../../apps/api/src/config.ts), [runtime.ts](../../../apps/api/src/runtime.ts),
  [registrations/routes.ts](../../../apps/api/src/registrations/routes.ts), and
  [tests/support.ts](../../../apps/api/tests/support.ts).
- [staff main.tsx](../../../apps/staff-web/src/main.tsx) and
  [staff vite.config.ts](../../../apps/staff-web/vite.config.ts).
- [bidder index.html](../../../apps/bidder-web/index.html),
  [bidder main.tsx](../../../apps/bidder-web/src/ui/main.tsx), and
  [bidder vite.config.ts](../../../apps/bidder-web/vite.config.ts).

Context and status documents updated or created for this work:

- [API README](../../../apps/api/README.md),
  [database and authorization contract](../../../docs/architecture/database-and-rls.md),
  [implementation review](03-implementation-review.md),
  [local verification evidence](../../../docs/evidence/create-and-publish-an-auction/local-verification-2026-12-07.md),
  and [handoff.md](../../../handoff.md).
- The accepted [publication specification](01-publication-spec.md) and
  [issue breakdown](02-issue-breakdown.md) are untracked working documents and should accompany
  this review, together with the repository contracts linked above.

## Verification and review focus

The recorded working-tree run of `npm run test:api` passed 50 tests against a marked disposable
PostgreSQL instance. The suite includes staff activity and identity checks, private drafts, public
reads, stale updates, audit rollback, direct privilege checks, concurrent edit/publication,
suspension while a staff write waits, and start-time evaluation after a lock wait. The initial
staff, draft and HTTP tests were observed failing before the corresponding implementation;
additional validation and privilege checks also exposed failures before correction.

`npm run typecheck:api`, `npm run typecheck:staff-web`, both web builds, `npm run test:bidder-web`
and targeted ESLint passed. The staff build emitted a chunk-size advisory. These are point-in-time
results for the uncommitted working tree, not evidence of a verified commit. The
[verification record](../../../docs/evidence/create-and-publish-an-auction/local-verification-2026-12-07.md)
contains details and limitations.

The browser-control service was unavailable, so the staff and public screens have not been
visually or interactively verified. The local identity provider is a fake for synthetic testing;
real Cognito sign-in, token expiration, logout and managed-login session behavior, proxy routing,
deployed credentials, operational controls, and full audit tamper resistance have not been
verified. No AWS commands were run. The owner may perform the browser exercise described in the
README; deployed verification remains user-operated and separately authorized.

Please assess whether the implementation satisfies the accepted spec and the repository's RLS,
authorization, transaction and audit contracts. In particular, examine whether the definer-function
and forced-RLS design is safe under effective privileges; whether suspension and publication
locking provide the intended current-account and time guarantees; whether published data remains
editable and draft data stays private through every available interface; whether the audit contains
what the product requires; whether the browser identity and session flow meets the accepted bound;
and whether the tests provide meaningful evidence for these claims. Identify defects and missing
checks separately from proposed enhancements, with file and line references where possible.
