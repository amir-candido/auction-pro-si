# Auction code quality - local verification

The bidder auction detail page now says that lot details are unavailable on the page, rather
than asserting that no lots exist. The existing synthetic route test first failed on the old
message and then passed with the revised text. Its public auction fixture now follows the wire
type and checks the displayed premium.

`npm.cmd run test:bidder-web` passed all three tests. `npm.cmd run build:bidder-web`, targeted
ESLint for the bidder route and test, and `git diff --check` passed.

The shared image parser and storage adapter moved out of the auction route implementation so
auction images and lot photos can use them without importing another capability's route. Route
dependency types for settings and lot photos now describe the dependencies each uses. The existing
auction-image, lot-photo HTTP and image-storage tests passed against synthetic PostgreSQL after
Docker Desktop started; API type checking and targeted ESLint passed.

The auction screen now derives its lot view from the current route instead of separately storing
that state, and no longer tracks a separate handled path. The connected lot journey checks browser
history back and forward and the discard prompt for an edited lot; the editor journey checks
creating and first saving a new form after deletion. The first-save regression initially failed
when a refreshed list reset the new editor during navigation; route reconciliation now ignores
list-only refreshes and the test passes. The
history test passed before the refactor. An intermediate refactor reproduced the existing false
unavailable message after deletion; keeping the selected editor until the route changes restored
the existing regression. The final 25-test staff suite passed, including connected lot editing,
navigation, conflicts, deletion and unsaved changes. Staff type checking, build and targeted
ESLint passed. The build reports its existing large-chunk warning and tests report React list-key
warnings. The owner reported that the requested synthetic browser checks passed, including the
staff draft, lot navigation, discard prompt and deletion journeys; the bidder detail check was
requested if a published synthetic auction was available. The report did not specify whether one
was available. The unused TypeScript delete wrapper was removed,
and the HTTP deletion documentation now matches the approved related-record deletion behavior;
the database function remains in place.

The HTTP save contract now requires `sellerId` (a UUID or null). The existing staff client already
sends it, and the owner previously confirmed there are no independently deployed staff clients.
The HTTP journey first failed because an omitted field was accepted (201 rather than 400), then
passed after request parsing was updated; it checks omitted values on both creation and update.
The database function's separate compatibility behavior remains unchanged. In the full API run,
73 of 77 tests passed; four failed because synthetic callers omitted the now-required field. All
four affected test files passed after updating those callers (five tests), and the HTTP journey
passed again. API and staff type checks, targeted ESLint and the full staff suite passed. This is
working-tree verification, not deployed verification.

The staff editor separation was reviewed against the current workflow. Its draft, save,
publication, image and conflict state also coordinate list refreshes, route selection, lot navigation
and unsaved-change protection. Extracting only the form would pass that state and its operations
across a broad interface; separating the complete workflow would require changing those ownership
boundaries. The existing screen keeps them together, so no extraction was made in this slice.
Revisit the boundary when a concrete change makes a smaller workflow interface useful.

The existing bidder route test now holds a synthetic list response pending, checks the loading
message, and verifies that an empty response replaces it with the empty state. This covers existing
behavior and did not require an implementation change or a red step. `npm.cmd run test:bidder-web`
passed all three tests; targeted ESLint and `git diff --check` passed. No browser or database was
used for this test. The owner subsequently confirmed viewing the published synthetic Summer Lever
Collection detail page at `/auctions?auction=f1731f61-6aa4-4795-be3b-641a0f474483` in the bidder
browser UI.
