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
