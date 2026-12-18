# Auction database navigation - local verification

The owner selected the database maintainability follow-up. The publication contract now points to
the generated current schema, migration 013, role provisioning and runtime checks. The staff
request walkthrough no longer points to the original migration as the current publish definition.
The API query wrapper is called `saveAuction`, reflecting its support for both draft and published
edits. The existing `save_draft` database interface is retained: renaming it solely for clarity
would require a coordinated migration, runtime-check and caller change without changing behavior.

Before the refactor, the targeted HTTP journey, shared validation and runtime-role tests passed.
Afterwards, `node --test apps/api/tests/staff-access.test.ts` passed all 16 tests;
`npm.cmd run typecheck:api`, targeted ESLint, `npm.cmd run db-reference:check` and
`git diff --check` also passed. The reference check used the local synthetic PostgreSQL instance.
No deployed verification was performed.
