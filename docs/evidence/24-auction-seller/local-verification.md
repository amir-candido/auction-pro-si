# Auction seller assignment local verification

## Seller creation entry point update

The owner later removed inline seller creation from the auction editor. The staff editor regression
first failed because the Create seller button was present, then passed after its removal while
showing an existing selected seller. Staff continue to create sellers on the Sellers page. The
inline-creation result below is historical evidence for the prior behavior.

## Original local verification

2026-12-18. Working tree implementation; no commit or deployed verification. Synthetic database
fixtures only.

The seller publication test first observed a draft without a seller publishing successfully
(HTTP 200 instead of the required 400). The passing seller test now covers draft assignment,
missing and nonexistent seller rejection, inactive staff denial, publication, post-publication
change rejection, public projection and database column restrictions, audit rollback, legacy
published edits and a reconstructed upgrade from the preceding schema. The interactive staff
editor test creates a seller inline and confirms its ID is included in the subsequent save.

`npm.cmd run test:api` passed 69 tests and `npm.cmd run test:staff-web` passed 24 tests;
`node --test apps/api/tests/sellers.test.ts` passed the additional assignment-audit rollback and
public-column checks. API and staff type checks, staff build, targeted ESLint and the generated
database-reference check were run separately. A real browser and deployed AWS verification remain
open; local verification is not release acceptance.
