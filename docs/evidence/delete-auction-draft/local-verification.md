# Delete auction draft - local verification

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

## Draft contents deletion - working tree, 2026-12-19

The owner subsequently deleted `New Auction` successfully in the synthetic browser and reported
an erroneous "This auction is unavailable" alert after deletion. The interactive staff editor
regression reproduced both the error and the success message. Keeping the old route handled until
navigation reaches the list makes the regression pass; a fresh browser retry remains outstanding.
`npm run test:staff-web` passed all 24 tests; staff typecheck, targeted ESLint and `git diff --check`
also passed. The staff preview returned HTTP 200.

The owner approved deleting a never-published draft's lots, photos, registrations, and related
auction and lot audit history. At the earlier check, `New Auction` had three lots.
The HTTP photo regression first failed with 409 instead of 200; after migration 023 and the API
change, it passed, including stale-version protection and post-commit image cleanup.

`node --test --test-concurrency=1 apps/api/tests/draft-lots.test.ts apps/api/tests/staff-access.test.ts apps/api/tests/auction-featured-image-http.test.ts apps/api/tests/draft-lot-photos-http.test.ts`
passed 26 tests. Following runtime-check changes, the staff access and photo HTTP suites passed 17
tests. API and staff typechecks and `npm run db-reference:check` passed. The staff suite passed
22 of 24 on its initial run because Node and jsdom used incompatible AbortSignals. The test setup
now bridges signals for Node's Request while retaining jsdom signals for browser events;
`npm run test:staff-web` passed all 24 tests. `node --test --test-name-pattern='draft deletion migration preserves' apps/api/tests/draft-lots.test.ts`
passed and preserved an existing lot during the migration 023 upgrade. The synthetic browser
harness was restarted on the existing saved database; the API and staff page returned 200 and
`New Auction` remained present with three lots. Real-browser verification remains pending.
Image cleanup is best effort; storage reconciliation remains a follow-up. No release acceptance is
claimed.

The owner approved permanent deletion of a never-published draft and its publication audit as a
specific exception on 2026-12-09. The draft deletion HTTP test first returned 404; it passes after
implementation. The staff client test first failed because the operation did not exist, then passed.

`node --test apps/api/tests/staff-access.test.ts` passed 14 tests, including deletion, a stale or
missing version, inactive or unauthenticated staff, published auctions, linked records and rollback
of audit removal. The concurrent publish/delete test also passed separately after a test-only type
correction. Runtime roles have no direct audit delete grant and the public role cannot execute draft
deletion. `npm run test:staff-web` passed 16 tests. API and staff type checks, the staff build,
targeted ESLint, `git diff --check` and `npm run db-reference:check` passed. The build reported its
large-chunk warning. Reference generation and check used the marked disposable synthetic database.

The confirmation and navigation have not been verified in a browser because the browser-control
host was unavailable. Deployed migration, authorization and release verification remain separate.
No client or production data was used.

On 2026-12-12, a reported untitled draft was confirmed in the marked synthetic instance as a
never-published version-0 auction with one registration. The browser harness had seeded the
registration tests' two auctions, and the existing related-record protection returned 409.
The browser fixture now omits those seed auctions. A regression test first observed two auctions
and then passed with none; the normal deletion safeguard remains in place. Existing browser
fixtures required separate cleanup or reset. With the owner's approval, the two identified seeded
drafts and their three synthetic registrations were deleted in one transaction from the marked
local fixture. The fixture role's forced RLS remained enabled and its temporary deletion grants
were revoked before commit. A follow-up read confirmed zero matching auctions or registrations
and no remaining fixture-role delete grants. Other fixture data was preserved. Browser verification
remains open.
