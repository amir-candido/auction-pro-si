# Remove back-to-auctions links

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

Removed the remaining back-to-auctions control from staff Settings and links from the bidder
auction detail and error views. Existing staff navigation and the bidder site's normal navigation
remain in place. A source search found no remaining instances in either application.

The bidder route test first failed because the detail link was present, then passed after removal.
`npm.cmd run test:bidder-web` passed all three tests, `npm.cmd run typecheck:staff-web` passed,
and targeted ESLint passed. Browser verification remains open. The bidder test runner stalled
inside the sandbox; the completed run used the approved outside-sandbox command.
