# Staff routing local verification

The owner approved `/staff/auctions` and `/staff/settings`, the `/publication` callback and
legacy entry, return to the requested page after sign-in, and prompts before discarding edits.
Browser navigation and the sign-in session are the agreed test seams.

The sign-in session regression test initially failed because the callback did not return to
`/staff/settings`; it passes after the change. `npm run test:staff-web` (11 tests),
`npm run typecheck:staff-web`, `npm run build:staff-web` and targeted ESLint passed. The build
reported its existing large-chunk warning. Local Vite returned HTML with HTTP 200 for both
staff routes and `/publication`.

The browser-control host was unavailable. The authenticated menu, direct links, browser
back/forward and discard confirmation require synthetic browser verification. Deployment
hosting must serve the app entry for the routes and remains unverified.

## Preview-aligned auctions list

The connected list uses a searchable Cloudscape table, with auction title, publication status and
scheduled close. Lot and bidder counts in the preview are not supplied by the publication API.
The existing connected create, edit and publish operations remain in use. The rendering test first
failed because the connected table component did not exist, then passed after implementation.
`npm run test:staff-web` (12 tests), `npm run typecheck:staff-web`, `npm run build:staff-web`,
targeted ESLint and `git diff --check` passed; the build reported the existing large-chunk warning.
Interactive search, navigation, creation and visual comparison remain to be checked in a browser.

## First save of a new auction

Create auction now opens an unsaved form. Save draft sends the details to a single authenticated
transaction that creates and saves the draft. The HTTP test initially failed because the create
operation discarded the submitted title; it passes after the change and also checks that a
database-rejected save leaves no auction. `node --test apps/api/tests/staff-access.test.ts` (13
tests), `npm run test:staff-web` (13 tests), API and staff type checks, staff build, targeted ESLint
and `git diff --check` passed. The build reported its large-chunk warning. The actual browser
interaction and deployed configuration remain unverified.

## Auction date-time pickers

The owner chose the auction's named time zone. Bidding start precedes close; the picker converts
local selections to absolute timestamps and requires a choice for repeated daylight-saving times.
Nonexistent local times prevent saving. The conversion test initially failed because the conversion
module did not exist; it passes for an Edmonton normal time, daylight-saving gap and repeated time.
`npm run test:staff-web` (14 tests), `npm run typecheck:staff-web`, `npm run build:staff-web`,
targeted ESLint and `git diff --check` passed. Browser interaction remains to be verified; the
build reported its large-chunk warning.

The owner subsequently reported that clicking a date-time field did not show a picker. The input
now requests the native picker on click when supported. Existing staff tests (14), type check,
targeted ESLint and `git diff --check` passed. Browser control remained unavailable, so no
click regression test or verification of the reported defect was possible. The fields are disabled
until a valid auction time zone is entered.
