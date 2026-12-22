# Staff lot breadcrumbs

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The lot list and editor use breadcrumbs for Auctions, the selected auction, Lots and the
current editor. Breadcrumb navigation retains the existing unsaved-edit and busy protections.

The connected synthetic staff test first failed because the auction breadcrumb was absent.
After implementation, `npm.cmd run test:staff-web` passed all 25 tests, including navigation
to the auction, lot list and auction list and the unsaved-change cases. Staff type checking
and targeted ESLint passed. Real-browser verification remains open.

The owner subsequently requested moving the breadcrumbs above the lot card in place of the
Auctions title. The connected staff test first failed because the breadcrumbs followed the card
heading; it passed after the layout change. All 25 staff tests, staff type checking and targeted
ESLint passed. Browser visual verification remains open.
