# Remove empty auction creation - local verification

2026-12-15. The owner approved removal of the unused empty-body HTTP creation path after
review. The connected editor sends full details. The database creation function remains part of
the authenticated create-and-save transaction.

- Red: `node --test --test-name-pattern "staff and visitors use the publication HTTP journey" apps/api/tests/staff-access.test.ts` observed 201 instead of the required 400 for an empty request.
- Green: the same test passed, including missing and empty object bodies and an unchanged auction list.
- `node --test apps/api/tests/staff-access.test.ts apps/api/tests/settings.test.ts`: 17 passed with synthetic PostgreSQL. Existing version-zero fixtures use the database seam; settings uses the current HTTP contract.
- `node --experimental-strip-types --test apps/staff-web/tests/auction-client.test.ts`: 5 passed.
- `npm.cmd run typecheck:api` and `npm.cmd run typecheck:staff-web`: passed.
- Targeted ESLint on the changed API and staff code and tests: passed.

This changes the documented HTTP contract. Deployed verification and release acceptance remain
separate.

Follow-up consumer review: the local repository search found no connected application caller of
the removed empty-body method; tests were migrated. The first-release spec excludes a public
third-party API, but this does not establish what independently deployed clients use. The configured
remote is `amir-candido/auction-pro-si`; GitHub tracker access could not be checked because the
`gh` CLI is unavailable. No deployed systems were inspected.

The owner subsequently confirmed that there is no independently deployed staff client and that
all code exists in this repository and GitHub. The local caller search and this confirmation
resolve the consumer question for this change.
