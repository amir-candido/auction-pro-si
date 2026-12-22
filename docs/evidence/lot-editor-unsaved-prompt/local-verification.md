# Lot editor unsaved prompt

On 2026-12-22, the owner reported that the requested synthetic browser checks passed.
This supersedes earlier pending-browser notes below.

The lot editor treated any open form as unsaved, prompting when staff returned to the auction
without changing a lot. The connected synthetic staff regression first failed with one prompt
where zero were expected. The editor now compares its fields with the saved lot or new-lot
defaults. The regression checks unchanged, changed and restored values, and the existing new-lot
test checks that a changed form still prompts.

`npm.cmd run test:staff-web` passed all 25 tests, including the connected API/database workflow.
`npm.cmd run typecheck:staff-web` and targeted ESLint on the lot editor and regression test
passed. Real-browser verification remains open; this is a locally verified working-tree fix.
