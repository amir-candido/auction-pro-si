# Verification

## Auction description, closing and collection details

On 2026-12-08 the working tree added optional auction description, closing time, collection location
and collection instructions. The synthetic database test first failed because the columns did not
exist, then passed with migration 005. The publication HTTP test exercises saving, publishing,
reading and editing the fields, and rejects an ambiguous close timestamp and a close before start.
`npm run test:api` passed 53 tests including the generated schema drift check;
`npm run test:staff-web`, `npm run test:bidder-web`, `npm run typecheck:api`,
`npm run typecheck:staff-web`, `npm run build:staff-web` and `npm run build:bidder-web` passed.
No browser or deployed verification was performed. The closing time is displayed data only and
does not implement lot availability, bidding or closing. The full-replacement HTTP request adds
required nullable keys, so coordinate independently deployed clients before rollout.

These are dated verification records. They describe the tested working tree or deployed preview at
the time stated; they do not establish release acceptance. Use synthetic data for development
and verification. Deployed AWS verification remains user-operated unless separately authorized.

The owner later reported that the publication browser journey was verified. The detailed exercise
and its scope have not yet been recorded. Earlier statements about unavailable or deferred browser
checks below describe the status at the time of each record.

## Auction publication

Status: implementation and automated local checks complete; browser journey not verified. This is
not release acceptance. All database identities, JWTs and auction data were synthetic.

The first staff-access test was run red against the existing database and failed because the
staff membership relation did not exist. The first draft test failed because the create function
did not exist. The first HTTP journey returned 404 before the routes were implemented. Validation
and runtime privilege tests also exposed missing checks before they were added. The current suite
exercises active and inactive staff, bidder-pool rejection, draft privacy, publication and audit,
invalid and stale changes, public reads, context cleanup, restricted direct privileges, denial
of excessive runtime grants, audit rollback, a concurrent edit, suspension racing a staff write,
and start-time validation after the auction lock is released.

Checks on the working tree:

- `npm run test:api`: 50 passed against the marked disposable PostgreSQL instance.
- `npm run typecheck:api` and `npm run typecheck:staff-web`: passed.
- `npm run build:staff-web` and `npm run build:bidder-web`: passed. The staff build reports a
  Vite chunk-size advisory.
- `npm run test:bidder-web`: passed.
- Targeted ESLint on the changed API and new screen files: passed.
- The bidder development proxy returned an empty published list from the synthetic API.

The browser-control host returned unavailable on two attempts; no staff or public screen was
visually or interactively verified. The [API README](../apps/api/README.md#auction-publication)
describes a loopback-only browser harness and the commands to repeat that exercise. Check an
incomplete draft, a complete save and publish, the public empty-catalogue detail, and screen
layout. The harness uses a fake identity provider, so real Cognito, managed-login logout,
reverse-proxy routing, deployment configuration and audit tamper resistance remain unverified.
No deployed AWS commands were run.

### Published auction edits

The owner directed that staff can edit auction details after creation, including after publication.
The HTTP journey regression test first returned 409 for a complete published edit; after migration
004 it passes and verifies the public title, time zone, terms, premium, deposit and start time,
including a past start. It also checks the prior terms/version in the attributed audit, a stale
edit returning 409 and an invalid edit returning 400 without changing the public title.

On the updated working tree `npm run test:api` passed 50 tests; `npm run typecheck:api`,
`npm run typecheck:staff-web`, `npm run build:staff-web`, targeted ESLint and `git diff --check`
passed. The staff build retained its chunk-size advisory. Browser interaction remains unverified.
The previously started synthetic browser harness uses the earlier database migration and needs to
be restarted to exercise migration 004; do not discard its current synthetic data without checking
whether it is still needed.

### API organization refactor

The owner deferred the browser exercise and approved the focused API refactor. Shared token
verification and identity transaction handling preserve the separate staff and bidder settings,
read-only registration transaction, staff write transaction and connection discard on error.
Publication queries and startup checks are in focused modules. The existing HTTP journey now also
checks that a contaminated staff connection is rejected and a subsequent write succeeds, and that
a staff token cannot access the bidder registration route.

On the refactored working tree, `npm run test:api` passed all 50 tests, `npm run typecheck:api`
passed, targeted ESLint on the changed API files and staff test passed, and `git diff --check`
passed. An intermediate full-suite invocation exited at the test-file level without individual
failure details; the targeted staff suite and the subsequent full suite passed. Browser and
deployed verification remain outstanding; the browser exercise is deferred by the owner.

#### Publication styling follow-up

The publication screen now uses the staff preview's Cloudscape dark default, light/dark toggle, sticky top navigation and content layout. The Northfield name is synthetic preview data and is not hard-coded into the connected publication screen. `npm run typecheck:staff-web` and `npm run build:staff-web` passed. Browser-control access was unavailable, so visual and interactive verification of both themes remains outstanding.

## Publication API contract

2026-12-07, synthetic data, working tree. The owner accepted the direction and authorized the
local change; no commit or deployed verification is implied.

TDD observations: the staff HTTP journey first failed because the staff read contained extra
snake-case and database fields; after explicit projection it passed. The incomplete-save regression
then failed because the old endpoint returned 200 for a missing-field request; after parsing the
full request it passed. Subsequent HTTP assertions cover rejected extra and incorrectly typed fields,
version and numeric bounds, timestamp and premium formats, unchanged version/title and absent edit
audit on rejection, exact public keys, a bigint round trip, and the existing save/publish/edit and
stale-version journey. Existing PostgreSQL tests cover access, locks, lifecycle and atomic audit.

- `node --test apps/api/tests/*.test.ts`: 53 passed against disposable PostgreSQL 16.
- `npm run typecheck:api`, `npm run typecheck:staff-web`: passed.
- `npm run build:staff-web`, `npm run build:bidder-web`: passed; staff Vite build reports a
  chunk-size warning.
- `npx eslint` on the changed TypeScript files: passed.
- The checked-in generated database reference was checked by the API suite.

The browser journey remains deferred as directed; no browser end-to-end or deployed AWS verification
was performed. The staff response and save requirements change the prior HTTP behavior; coordinate
independently deployed consumers before rollout. Review the working tree before committing.

## Publication database maintainability

The owner accepted the proposed contract, generated reference, targeted test and upgrade investigation on 2026-12-07. The local results below use the synthetic PostgreSQL 16 Compose service; deployed checks remain separate.

The current `save_draft` accepts a past start on an already published auction; the accepted publication spec does not expressly settle that edit-time rule. This records current behavior and does not decide a new product rule.

### Locally verified on the working tree

- The publication contract records the current operations, lifecycle matrix, permissions, identity, transactions, errors and links to tests. The past-start published edit is existing behavior and is covered by the existing HTTP journey; no new product decision is asserted.
- A full `auction_app` schema reference uses the actual role manifest and migrator on a uniquely named synthetic database, with the Compose-pinned PostgreSQL 16 `pg_dump`. The reference is inspection-only. It also indexes the registration capability; separate capability dumps are unnecessary at the current size. Cluster roles and effective membership remain outside the dump.
- TDD red: `node --test apps/api/tests/database-reference.test.ts` failed because the generator did not exist. After implementation, the test passed. Repeated `npm run db-reference:check` comparisons passed; a temporary synthetic edit was rejected with the documented stale-reference message and then restored. CI has a reference-check job; its hosted execution has not been observed.
- `node --test --test-name-pattern='same invalid required details' apps/api/tests/staff-access.test.ts` passed. It exercises named-zone, premium, deposit and terms failures through publication and published edit, including version and audit rollback. The past-start difference already has an HTTP test.
- `node --test --test-name-pattern='upgrading a synthetic publication' apps/api/tests/staff-access.test.ts` passed, including the added post-upgrade checks. The test reconstructs the 003 publication schema inside the existing synthetic fixture (which also installs fixture-only policies), creates draft and published data and audit, runs the real migrator twice, checks preservation, RLS, ownership, selected effective privileges and public visibility, and edits terms. It is not a complete historical deployment simulation or a substitute for an upgrade test when a future migration changes this capability.
- `npm run test:api`: 53 passed before the final expansion of the upgrade test; the expanded test passed independently. `npm run typecheck:api` and `git diff --check` passed. The browser journey and deployed verification remain deferred as previously recorded.

The optional shared SQL predicate was considered and left out: the current lifecycle difference requires clear operation-specific checks, and the new behavioral coverage provides change protection without introducing another privileged database function. Reconsider extraction when a concrete field change makes the shared invariant materially harder to maintain. No migration or product behavior changed in this task.

## Staff publication architecture

2026-12-07. Working-tree implementation; no commit or deployed release. Synthetic test data only.
The owner accepted the architecture and implementation, including session, typed client and
publication workflow. See the [task](architecture/frontend-and-api.md#auction-publication)
and [architecture](architecture/frontend-and-api.md#staff-application-architecture).

Observed defects: the original screen could discard unsaved edits when selecting an auction, show an
empty list while loading or after failure, and report a completed create as failed when its refresh
failed. A write could race with further screen actions. Proposed and implemented: confirmation,
explicit list and pending state, separate write/refresh outcomes and conflict recovery. These are
implemented; the refresh outcome has an automated regression test. The visual interaction and
unsaved-change defects remain pending browser verification and must not be described as fully verified.

TDD red evidence: the first auction-client test failed with `ERR_MODULE_NOT_FOUND` before the
client existed; the session mismatch test failed with `ERR_MODULE_NOT_FOUND` before the session
existed; the write/refresh regression test failed with `ERR_MODULE_NOT_FOUND` before the workflow
operation existed. Each passed after implementation. Other tests were added for contract coverage.

Checks:

- `npm run test:staff-web`: session state mismatch and cleanup, PKCE exchange and 401, logout URL,
  typed client operations and conflict mapping, validation guidance, successful write followed by
  failed refresh, and failed write without refresh.
- `npm run typecheck:staff-web`: passed.
- `npm run build:staff-web`: passed; Vite reported chunks larger than 500 kB.
- `npx eslint apps/staff-web/src/staff-session.ts apps/staff-web/src/staff-app.tsx apps/staff-web/src/staff-entry.tsx apps/staff-web/src/publication.tsx apps/staff-web/src/publication/*.ts`: passed at the time, before the module rename.
- `git diff --check`: passed for tracked changes.

The tests do not render Cloudscape controls or exercise browser navigation, selection, confirmation,
pending controls, conflict recovery or the complete sign-in/publication journey. Those UI behaviors
are implemented but require the existing deferred synthetic browser exercise before verification is
claimed. Real Cognito behavior, logout/revocation timing, proxy and deployed acceptance remain
separate user-operated checks. The managed-login logout redirect alone does not revoke tokens.
No database or API behavior changed. No commit was made.

## Protected registration read

Date: 2026-12-06. Scope: synthetic data on the disposable Docker PostgreSQL 16.14 instance,
working tree only. The [implementation draft](../issues/shared/protected-registration-read/README.md)
records the accepted outcome and remaining deployed gates. This is not a release acceptance,
a committed-fix verification, or evidence about real Cognito configuration.

### Commands and outcomes

- `npm run test:api`: 39 tests passed, including a separate API process and the actual pool,
  migrator, RLS policies and runtime login. The sandbox blocks localhost; the command ran with
  elevated local permissions. The same suite passed after recreating the disposable container
  from an empty data directory, exercising Compose initialization and role bootstrap.
- `npm run typecheck:api`, `npx eslint apps/api/src apps/api/tests` and `git diff --check`:
  passed on the working tree.
- `npm run test:bidder-web`, `npm run build:bidder-web` and `npm run typecheck:staff-web`:
  passed after the shared dependency lockfile changed.
- The role manifest was executed with `psql -v ON_ERROR_STOP=1` in a separate network-isolated,
  temporary PostgreSQL 16 container. All three roles and the migration membership were created.
  Inspection showed the owner cannot log in; the two logins and owner are not superusers, cannot
  bypass RLS, and lack database or role creation. The temporary container was stopped.
- A second fresh, network-isolated temporary container initialized the synthetic-instance guard
  from the Compose initialization SQL. The test fixture rejects an unmarked database before
  creating roles or databases. The marker is an operational safeguard, not authentication.
- `npm audit` identified five advisory entries in existing shared frontend and development
  dependencies; `npm audit --omit=dev` identified the React Router entries. Applicability and
  remediation remain a separate task.

### Security and transaction evidence

The fixtures include two bidders in one auction and the first bidder in another. HTTP tests cover
both own registrations, optional response fields, the shared 404, header spoofing, untrusted Host,
invalid or missing credentials, wrong issuer and client, ID tokens, signature tampering, missing
and expired claims, future issuance and the 300-second age boundary. The real JOSE remote-key
resolver is exercised with synthetic keys for fetch failure, cached-key outage, cooldown and
rotation. A service error emits a fixed structured event without the token.

Direct runtime SQL confirms forced RLS, the non-owner role, denied writes, restricted columns,
role switching, public-schema creation and a privileged built-in function. Empty, absent and
unmatched contexts see no protected rows. The SQL test explicitly shows the accepted limit:
arbitrary SQL as the runtime can set another identity tuple. Removing the identity policy's
cross-table `account_id` grant caused SQLSTATE 42501. Removing the same-table
`registration.bidder_account_id` grant did not cause a permission error on `SELECT id` on
PostgreSQL 16.14; RLS still filtered rows. The migration retains the approved explicit grant.

A committed account suspension denies the next HTTP request. Coordinated statement-level tests
hold reads at advisory-lock barriers while suspension or ownership transfer commits: the in-flight
statement retains its original snapshot; subsequent statements see the new status or owner.
The API query and its policy checks are one statement. The extra barrier is a test-only SQL seam,
not an in-flight HTTP-disconnect test.

Commit and explicit rollback leave no identity context on a reused connection. Contamination,
failure before context setup, a query error after context setup, PostgreSQL cancellation and a
statement timeout discard the physical connection. The pool acquires a clean connection afterward.
The wrapper destroys the connection on errors rather than attempting cleanup and returning it;
the tests consequently verify disposal rather than simulating a failed rollback.

The migration runner rejects privileged or broadly associated logins, verifies applied checksums
and can run twice without changing the registration. Startup refuses a privileged, broadly
associated or database-creating runtime login, unexpected table ownership and missing forced
RLS. A terminated idle connection produces a fixed event rather than an unhandled pool error.

### Remaining gates

The PostgreSQL major version for deployment, actual database provisioning and credential
delivery, deployed role/grant inventory and reverse-proxy Host behavior require verification.
The five-minute local age check does not establish real Cognito token lifetime, logout confirmation,
refresh-token revocation, browser session handling or clock synchronization. Those are separate,
user-operated deployed checks. No capacity, backup/restore, client release, or real-data acceptance
is claimed. Future writers and registration/proof workflows remain separate slices.

References: [PostgreSQL row security](https://www.postgresql.org/docs/16/ddl-rowsecurity.html),
[PostgreSQL SET](https://www.postgresql.org/docs/16/sql-set.html),
[Cognito token verification](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html),
and [JOSE remote JWKS options](https://github.com/panva/jose/blob/main/docs/jwks/remote/interfaces/RemoteJWKSetOptions.md).

## Synthetic preview tracer

On 2026-12-03, after explicit owner authorization, the agent verified the approved non-root
identity in account `373130539423` and region `ca-central-1`, reviewed and executed the preview
change set, and observed stack `AuctionProBidderPreview` reach `CREATE_COMPLETE`. The operator
publisher verified the entry, marker and assets for revision `b6e9eac706477d90661a520d3bb979d4efd07109`
and archive SHA-256 `7f7086403cc53a51c8310b2b5ed1d6b16ac1e6286f40bee4b4f278fa2cc9018f`.
The HTTPS root and nested route returned the expected entry digest, HTTP redirected to HTTPS,
and a missing asset and anonymous direct S3 request each returned 403. The distribution and
bucket were retained. These are point-in-time synthetic checks, not release acceptance or a
complete security review. The [architecture](architecture/frontend-and-api.md#bidder-frontend-delivery) records the accepted delivery direction.

The owner deferred preview artifact preservation, recovery or forward-fix rehearsal, scoped
permission and teardown verification, and the browser visual check. Revisit them only when the
owner raises them. Deployed AWS operations remain user-operated by default.

### Repeat publication and resource inventory

On 2026-12-03 the same synthetic artifact was published again; the publisher exited successfully
and verified the entry, marker and asset bytes after invalidation. Root and a nested route returned
HTML containing the preview banner; the missing asset and direct S3 request returned 403. HTML
inspection did not establish a visual browser check. OAC import and drift were checked. These are
point-in-time observations, not a recovery rehearsal or release acceptance.

The operator-stage preview used stack `AuctionProBidderPreview`, distribution `E32CHFJYNW3W6N`,
bucket `auctionpro-bidder-preview-373130539423-ca-central-1`, and the separately managed
`AuctionProBidderPreviewOac` stack and OAC `EW61BKQ768Z18`. Temporary OAC import roles also exist.
The operator used `devAdmin`; no publisher role or GitHub OIDC workflow was deployed. The bucket
and distribution are retained. Inventory actual associations, roles and retained objects before
any separately authorized lifecycle action; do not infer current state from this record.

Issue #5 was closed as not planned; its deferred acceptance criteria remain unverified. The
operator-led repeat did not verify restricted publisher permissions, concurrent publication,
recovery or teardown.
