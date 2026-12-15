# Delete auction draft - local verification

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
