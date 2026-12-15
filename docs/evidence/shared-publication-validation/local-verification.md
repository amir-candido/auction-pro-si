# Shared publication validation - local verification

The owner requested a daylight-saving test correction and shared PostgreSQL publication validation.
On Node 24.22.3 with tzdata 2026e, the previous Edmonton test failed: it expected a nonexistent
2027 spring time, but returned `2027-03-14T08:30:00.000Z`. Alberta now uses year-round UTC-6;
the test checks this and uses New York for the spring gap and repeated autumn time.

The existing database test for matching invalid publication and published-edit details passed before
the refactor. Migration 013 moves their common rules to an owner-only function and leaves the
future-start decision after the publication lock. Existing operation signatures, RLS, grants, audit,
and transaction behavior remain in place. A synthetic upgrade test checks data and operation grants;
the privilege test checks runtime roles cannot call the internal function.

Verification on the working tree:

- `node --experimental-strip-types --test apps/staff-web/tests/auction-datetime.test.ts`: passed.
- `npm.cmd run test:staff-web`: 22 passed.
- `node --test apps/api/tests/staff-access.test.ts`: 16 passed, including lifecycle, lock, audit, privilege, and upgrade checks.
- `npm.cmd run typecheck:api`: passed.
- `npm.cmd run db-reference:generate`: passed against synthetic PostgreSQL 16.
- `npm.cmd run db-reference:check`: passed.
- Targeted ESLint and `git diff --check`: passed.

These are local checks; browser and deployed verification were not performed.
