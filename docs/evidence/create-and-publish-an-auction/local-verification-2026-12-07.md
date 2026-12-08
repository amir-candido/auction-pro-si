# Auction publication - local verification, 2026-12-07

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
visually or interactively verified. The [API README](../../../apps/api/README.md#auction-publication)
describes a loopback-only browser harness and the commands to repeat that exercise. Check an
incomplete draft, a complete save and publish, the public empty-catalogue detail, and screen
layout. The harness uses a fake identity provider, so real Cognito, managed-login logout,
reverse-proxy routing, deployment configuration and audit tamper resistance remain unverified.
No deployed AWS commands were run.

## Published auction edits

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

## API organization refactor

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

### Publication styling follow-up

The publication screen now uses the staff preview's Cloudscape dark default, light/dark toggle, sticky top navigation and content layout. The Northfield name is synthetic preview data and is not hard-coded into the connected publication screen. `npm run typecheck:staff-web` and `npm run build:staff-web` passed. Browser-control access was unavailable, so visual and interactive verification of both themes remains outstanding.
