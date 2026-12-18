# Auction bid defaults - local verification

## Editable amounts when creating a lot

The owner observed that the prefilled opening bid and increment could not be edited in the new
lot form. The first regression run, `npm.cmd run test:staff-web`, failed at the assertion that
the opening bid field was enabled (23 passed, 1 failed). The form now permits editing and
migration 018 stores the submitted amounts while continuing to require auction defaults.

The full API suite passed 67 tests; targeted ESLint and the staff build also passed. The staff
suite passed 24 tests, including a connected journey that edits both prefilled values
and verifies the saved lot through the API. `node --test apps/api/tests/draft-lots.test.ts
apps/api/tests/draft-lots-http.test.ts` passed 9 tests, including authorization, migration,
audit and concurrent allocation. Both API and staff type checks passed. The synthetic browser
harness was restarted and reported ready after applying migration 018; an actual browser check
remains open. This fix is locally verified on the working tree, not a commit.

Synthetic PostgreSQL and uncommitted working tree. The first HTTP test failed with 400 when
auction creation received the new default fields; after implementation it passed.

- `npm.cmd run test:api`: 67 passed, including authorization, audit, concurrency, synthetic
  upgrade, migration history and generated reference checks. The suite initially found the
  generated reference stale; it passed after regeneration. A subsequent added rejection
  assertion passed in `node --test apps/api/tests/draft-lots-http.test.ts`.
- `npm.cmd run test:staff-web`: 24 passed. Its connected staff journey checked default values
  on lot creation and independent edited values through the real local API and database.
- `npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`, targeted ESLint,
  `npm.cmd run build:staff-web`, and `git diff --check` passed. The build reported the existing
  large-chunk warning; the staff suite emitted React key warnings.
- Fresh migrations and an upgrade preserving an existing synthetic auction and lot passed.
  The separate previously saved `auction_browser` database still has the earlier migration
  014 checksum mismatch and was not modified. Its recovery is separate from this upgrade test.
- The separate `auction_browser_test_8ed9ff72c6a8475aa34699553ae721fa` harness was restarted
  with the new migration and reported ready. Real-browser, deployed Cognito/AWS and release
  acceptance checks were not run.
