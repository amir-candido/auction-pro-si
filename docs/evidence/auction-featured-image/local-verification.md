# Auction featured image - local verification

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The local implementation stores auction image metadata in PostgreSQL and image bytes through a
filesystem adapter. Tests use synthetic data. This is not S3, deployment or release verification.

The HTTP test first failed with 404 because the image endpoint was absent. After implementation,
it passed with staff upload, draft privacy, published read, invalid image rejection, stale-write
conflict, replacement, removal, inactive staff denial and deletion cleanup. The database test
first failed because the image function was absent; it now covers versioning, public draft
visibility, attributable audit, audit rollback and inactive staff. A separate test applies migration
021 to an earlier schema and preserves a published auction. The storage test first failed because its module
was absent; it now covers persistence and removal.

Local checks: `npm.cmd run test:api` (72 passed), `node --test apps/api/tests/auction-featured-image-http.test.ts
apps/api/tests/auction-featured-image.test.ts apps/api/tests/auction-image-storage.test.ts`,
`npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`, `npm.cmd run test:staff-web`,
`npm.cmd run test:bidder-web`, `npm.cmd run build:staff-web`, `npm.cmd run build:bidder-web`,
`npm.cmd run db-reference:check`, and targeted ESLint passed. Bidder tests required the approved
unsandboxed command after an esbuild directory access error in the sandbox.

The synthetic browser harness was restarted against its existing test database; it reports ready
and `GET /auctions` returns 200. Real-browser verification remains open. Real AWS verification, an S3 implementation and
reconciliation of unreferenced files are separate follow-ups.
