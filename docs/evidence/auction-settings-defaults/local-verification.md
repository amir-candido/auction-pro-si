# Auction settings defaults - local verification

## Per-auction currency before first save

The owner requested a currency selector initialized from the business default. Staff can select
another supported two-decimal currency before first save; saved auctions keep their currency.
Changing the selection clears entered deposit, opening-bid and increment amounts rather than
converting them. Older create requests that omit currency retain the business-default behavior.

The API test first returned 400 for an explicit USD selection, and the editor test first failed
because no currency selector was present. Both passed after the implementation. Working-tree
checks with synthetic data: `npm.cmd run test:api` passed 82 tests; `npm.cmd run test:staff-web`
passed 25; the focused settings and editor tests, API and staff type checks, targeted ESLint and
database reference check passed. The checks include invalid currencies, authorization, audit
rollback, retained currency after settings changes, and fresh and upgrade migrations. Existing
React list-key warnings appeared. No new browser visual check or deployed verification was run.

## Per-auction deposit and increment

The new-auction form now selects No deposit by default and sends `depositRequired: false` on
first save. The connected editor test first failed because no deposit option was selected; after
the change, `node --experimental-strip-types --test apps/staff-web/tests/auction-editor.test.ts`
and `npm.cmd run typecheck:staff-web` passed. The test uses synthetic data and emitted an existing
React list-key warning. Browser and deployed verification were not performed.

On 2026-12-28 the owner requested removing the global deposit and bid increment controls.
New auctions no longer inherit previously saved values for those fields; staff set them per
auction. Existing settings data and auction values are retained. Working-tree verification:
the connected editor test first failed because the new auction inherited increment `200`;
after the change, `npm.cmd run test:staff-web` passed 25 tests, including the settings form
and creation flow. `npm.cmd run typecheck:staff-web` and targeted ESLint passed. React emitted
existing list-key warnings. Synthetic browser verification remains open.

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The owner requested moving Regional defaults to the Auctions settings tab and using saved settings
to prefill new auction forms. The connected staff UI test uses synthetic API responses. Its tab
assertion first failed because Regional defaults appeared under Business. After the move, the
staff suite passed. The time-zone assertion then failed because a new auction had no selected
zone; after loading the saved setting, the staff suite passed. The remaining-defaults assertion
then failed because the deposit was not preselected; after prefilling the matching fields, the
staff suite passed.

The test checks the Settings tab, the time-zone controls, the matching configured defaults, an
edited bid increment in the create request, and that an existing auction retains its own values.
Soft-close defaults are outside this slice. The settings read uses the existing authenticated
staff endpoint; the API and database contracts are unchanged. Default values are loaded when
the auction screen opens; currency is still selected by the database on first save.

Final checks: `npm.cmd run test:staff-web` passed 25 tests; `npm.cmd run typecheck:staff-web`,
targeted ESLint for the settings screen, auction screen and editor test, and `git diff --check`
passed. The suite reported existing React list-key warnings. Browser verification of the new
settings and creation flow remains open; this is working-tree verification, not release acceptance.
