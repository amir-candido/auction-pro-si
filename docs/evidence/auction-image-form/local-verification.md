# Auction featured image form - local verification

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The staff UI test seam covers selecting a synthetic image before saving, creating an auction with
an image, and retaining the preview and retrying when the image request fails after auction save.
Existing image authorization and storage operations remain in use.

The red step was `npm.cmd run test:staff-web`: the editor test failed because selecting a file
immediately sent the image request (version 2) instead of keeping it pending.

The working-tree change was checked with `npm.cmd run test:staff-web`,
`npm.cmd run typecheck:staff-web`, and targeted ESLint on the editor and its test. Synthetic
browser verification remains open; these checks do not establish deployed readiness.

## Featured image picker correction

The native file input displayed its empty-file label after a selection because the input is
cleared to permit reselecting a file. The editor now hides that input and exposes a choose or
replace button; it retains the selected preview across a successful save. The editor test first
failed on the visible native input, then failed when the replace control disappeared after saving.
Both assertions now pass, along with selection, removal and retry checks, on the working tree.
`npm.cmd run test:staff-web` passed 25 tests; the focused editor test, staff type check and
targeted ESLint also passed. No new visual browser check or deployed verification was run.
