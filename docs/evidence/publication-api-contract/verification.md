# Publication API contract verification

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
