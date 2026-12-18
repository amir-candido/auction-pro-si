# Synthetic browser persistence

The harness reuses a named synthetic database and runs migrations on startup. Compose specifies a
named PostgreSQL volume. Automated integration fixtures remain disposable.

The restart test initially failed because the old harness did not support isolated test ports or a
persistent database. After implementation, `node --test apps/api/tests/browser-persistence.test.ts
apps/api/tests/staff-access.test.ts` passed all 16 tests. `npm run typecheck:api` and targeted
ESLint passed. The restart test creates an auction through the staff API, stops and restarts a
separately configured harness, and reads the auction through the API. It does not test a PostgreSQL
container restart.

With owner approval, the running harness was stopped after a synthetic backup, the temporary
container was replaced with the named volume, and the backup was restored into `auction_browser`.
The original and restored databases each contained one auction. The authenticated staff API
returned that auction both before and after a PostgreSQL container restart and harness restart.
The snapshot remains at `tmp/auction-browser-preservation.dump` and reflects only the migration
point in time. The actual browser journey remains to be checked.
