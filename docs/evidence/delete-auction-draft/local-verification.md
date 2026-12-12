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
