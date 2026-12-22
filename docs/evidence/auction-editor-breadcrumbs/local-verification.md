# Auction editor breadcrumbs

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The auction list retains the Auctions title. Auction creation and editing instead show a
breadcrumb above the form; returning to Auctions uses the existing unsaved-change protection.

The staff editor test first failed because the breadcrumb was missing. After the change,
`npm.cmd run test:staff-web` passed all 25 tests, including the breadcrumb and discard
confirmation. `npm.cmd run typecheck:staff-web` and targeted ESLint passed. Browser visual
verification remains open.
