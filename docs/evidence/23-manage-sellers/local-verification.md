# Seller management local verification

2026-12-18. Working tree implementation; no commit or deployed verification.
All fixtures use the marked local synthetic PostgreSQL instance.

The first HTTP test failed with 404 instead of 201 before the seller endpoint existed. After
implementation, `node --test apps/api/tests/sellers.test.ts` passes: active staff create, list and
edit a seller; invalid names and inactive staff are denied; audit events are attributable; an
audit failure rolls back an edit; runtime audit writes are denied; public seller reads are denied;
and startup rejects disabled forced RLS. Fresh migration and reconstructed upgrade fixtures pass.

`npm.cmd run test:api` passed 69 tests; `npm.cmd run test:staff-web` passed 24 tests. The staff
suite includes a synthetic interactive auction-editor test; it is not a real browser verification
of the seller management screen. API and staff type checks, staff build, targeted ESLint and the
generated database-reference check were run separately. The seller creation and edit interface,
RLS, narrow functions and audit are documented in the seller HTTP interface.

Real-browser and deployed AWS verification have not been performed. Full audit tamper resistance
and an administrative audit viewer remain separate work. This record is local verification only,
not release acceptance.
