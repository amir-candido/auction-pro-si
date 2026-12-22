# Draft lot photos - local verification

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

Staff can add, order, view and remove photos on a saved draft lot. The first photo is identified
as the main photo. PostgreSQL checks current staff access, draft state and the lot version and
records each change with the actor. Files use the existing local auction image store. These checks
use synthetic data and do not establish release or S3 readiness.

The initial database test failed because the photo functions were absent; the HTTP test failed
with 404 before the endpoint existed. Both passed after implementation. Tests cover upload, ordering,
removal, stale versions, simultaneous updates, access denial, audit rollback, direct table privilege
denial, fresh and upgrade migrations and startup rejection when forced RLS is disabled. The staff
test drives upload and removal through the real local API and database.

`npm.cmd run test:api` passed 76 tests; `npm.cmd run test:staff-web` passed 24. API and staff
type checks, staff build, `npm.cmd run db-reference:check`, targeted ESLint and `git diff --check`
passed. An earlier API run exposed an upgrade fixture that needed to remove the new dependent
table; after adjusting the synthetic fixture, the targeted upgrade test and full suite passed.

The synthetic browser harness was restarted against the existing browser test database; it reports
ready and `GET /auctions` returns 200. Real-browser verification remains open. Public lot photos
are blocked by the accepted requirement that bidder-visible lots have a valid deadline and closing
group; the current lot implementation has neither. S3, deployed verification and reconciliation of
unreferenced files remain follow-ups.

## Lot editor and bulk upload

The owner moved photo management into the selected lot's editor and requested bulk upload.
The connected staff test first failed because photo controls remained on the lot list. It now
checks that the editor hides controls for other lots, selects multiple files, persists them in
order, reports a partial upload and saves the lot using the updated version. Photos save
immediately; the editor says this and asks staff to save a new lot before adding photos. The
staff suite, type check, build and targeted lint passed locally; real-browser verification remains
open.
