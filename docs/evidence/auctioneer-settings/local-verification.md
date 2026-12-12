# Auctioneer settings local verification

The staff header displays the saved business name and updates after a successful Settings save.
The header rendering test failed before the change and passes afterward. `npm run test:staff-web`
(15 tests), staff type check and build, targeted ESLint, and `git diff --check` passed. The build
reported a large-chunk warning; browser verification remains outstanding.

2026-12-08. Synthetic PostgreSQL 16 and synthetic identities only. The initial settings HTTP test
failed with 404 before the endpoint existed, then passed after implementation. The audit-failure
check initially returned 403 for an audit policy failure; the settings write now reports service
failure and rolls back, and the test passes.

`npm run test:api` passed 54 tests, including save/read, missing authentication, inactive staff,
direct table and public-role denial, attributed audit and rollback when audit insertion fails. The
generated database reference check passed. `npm run test:staff-web`, `npm run typecheck:api`,
`npm run typecheck:staff-web`, and `npm run build:staff-web` passed. The build reported its existing
large-chunk warning. This is working-tree verification; no browser or deployed verification was
performed. Logo upload, public display of these settings and automatic use of regional defaults in
other journeys are outside this slice.

The connected staff application's left navigation was subsequently added to both Auctions and
Settings. `npm run test:staff-web`, `npm run typecheck:staff-web`, `npm run build:staff-web` and
`git diff --check` passed. The browser access host was unavailable, so the navigation was not
exercised in a browser.


## Auction defaults - 2026-12-08

The settings HTTP regression first returned 400 for a request containing the new defaults. After
implementation, `node --test --test-isolation=none apps/api/tests/settings.test.ts` passed against
synthetic PostgreSQL. It covers save and reload, invalid values, staff access, audit and a failed
audit write. `npm run typecheck:api`, `npm run typecheck:staff-web`, `npm run test:staff-web`,
`npm run build:staff-web`, and `npm run db-reference:generate && npm run db-reference:check` passed.
The build reports a bundle size advisory. Browser and deployed checks were not performed. Defaults
are saved only; applying them to new auctions and lots remains a follow-up.

## Settings load report - 2026-12-08

Observed: the owner reports “Settings could not be loaded” after opening Settings. The environment
and HTTP response are not yet known. A fresh synthetic-database regression now checks the initial
GET before saving any settings; `node --test --test-isolation=none apps/api/tests/settings.test.ts`
passed. This does not reproduce or resolve the reported failure. The browser control host was
unavailable, so the reported journey could not be inspected. Identify the failing environment and
request status before selecting a fix.


Follow-up: the owner identified the local browser environment. On 2026-12-08 the process on port
3000 was the synthetic browser harness started on 2026-12-07. An unauthenticated local request to
`/staff/settings` returned 404, while `/staff/auctions` returned 401. The running harness predates
the settings route; the current synthetic HTTP test exercises that route successfully. Restarting
the harness is pending a decision about its disposable fixture data. No restart has occurred and
the reported browser journey remains unverified.

The owner approved discarding the synthetic fixture. The stale harness was restarted and the staff
Vite server restarted with synthetic identity configuration. An unauthenticated request through
`http://127.0.0.1:5173/api/staff/settings` now returns 401 rather than 404, confirming the current
route is reachable and requires authentication. The authenticated Settings browser journey remains
to be verified by the owner; the browser-control host is unavailable to the agent.

## Currency setting - 2026-12-08

The settings HTTP test first failed with 400 when a currency field was supplied. After the change,
`node --test apps/api/tests/settings.test.ts` passed against synthetic PostgreSQL, including saving
and changing the currency, clearing monetary defaults, authorization and audit rollback. The API
and staff type checks and staff build passed; the build retained its large-chunk warning. Settings
supports currencies with two decimal places. New auctions still use CAD; applying the saved default
to auction creation, browser verification and deployed verification remain outstanding.

## Settings save error - 2026-12-08

Observed: the owner reported a generic validation error while saving a currency. The synthetic
currency-change HTTP test continues to pass; the particular rejected field or running service
version has not been identified. A regression test first observed the generic response for an empty
auctioneer name, then passed after the API and screen were changed to show validation guidance.
This improves diagnosis; it does not establish that the owner's original failure is fixed. Browser
verification was unavailable because the browser access host was unavailable.

The owner supplied the rejected CDF settings payload. An authenticated HTTP regression using the
same field values passed against the current API and a disposable synthetic database. The current
settings endpoint does not return the exact text `Invalid settings`; the owner\'s running API
instance and migration state remain unconfirmed. The original reported failure remains open.

The reported browser request uses the local Vite proxy to port 3000. That listener was identified
as `apps/api/tests/browser-harness.ts`, started before the settings currency code changed. Its
process must be restarted to load the current API and migrations. Its fixture is disposable and
is deleted on shutdown, so the running harness was left untouched. The browser save after restart
remains to be verified.

## Staff notifications - 2026-12-08

Staff screens and the staff preview use a shared dismissible alert that requests scrolling into view
when its displayed text changes. The notification rendering test passed, along with staff tests,
type checking and the staff build. The rendering test verifies the dismiss control, not browser
scrolling or clicking; browser verification remains outstanding because the browser access host was
unavailable. The build reported its existing large-chunk warning.

## Settings tabs - 2026-12-08

The connected Settings screen groups identity, contact and regional settings under Business, and
auction and soft-close defaults under Auction. Save and discard remain shared across tabs. Staff
tests, type checking and the staff build passed; the existing tests do not exercise tab switching,
and browser verification remains outstanding. The build retained its large-chunk warning.

## Currency on new auctions - 2026-12-08

The synthetic HTTP test first failed because staff auction responses did not expose currency. After
implementation it verified that drafts created before and after changing the default retain CAD and
CDF respectively, and that the CDF auction can be published with a deposit and exposes its currency
and exact amount publicly. Staff and bidder browser verification and deployed verification remain
separate.

`npm run test:api` passed 54 tests, including the generated schema-reference check. Staff and bidder
tests passed, API and staff type checks passed, and both frontend builds passed. The staff build
retained its large-chunk warning. Verification used synthetic data on the working tree.
# Bidder registration instructions - 2026-12-08

The approved settings slice saves optional standard instructions for a future registration journey.
Staff approval remains required. The authenticated settings test first failed with HTTP 400 for the
new field, then passed after implementation. It covers save, reload, clearing, the initial empty
value, active-staff authorization and prior values in the existing audit. `npm run test:api` passed
54 tests; the expanded focused settings test passed afterward. `npm run test:staff-web` passed 10
tests; API and staff type checks, staff build, targeted ESLint and `git diff --check` passed. The
staff build reported its existing large-chunk warning. Browser interaction and deployed verification
remain outstanding. Instructions are not yet displayed to bidders.

# Bidder website settings - 2026-12-08

The authenticated settings test first failed with HTTP 400 when website fields were submitted,
then passed after the migration and API change. It exercises saving and reloading the fields and
a synthetic image, clearing them, and rejecting invalid colors, URLs, sort order, image data,
missing image description and an oversized image. Existing staff authorization and audit checks
continue to pass. `npm run test:api` passed 54 tests, and the expanded focused test passed afterward;
`npm run test:staff-web` passed 10 tests. API and staff type checks, staff build, targeted ESLint,
schema reference generation and `git diff --check` passed. The staff build reported its existing
large-chunk warning. Browser and deployed verification remain outstanding; these settings are not
yet applied to the public website.

