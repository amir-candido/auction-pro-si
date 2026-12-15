# Auction conflict recovery - local verification

The owner selected the editor conflict and reload simplification. The editor now uses a single
conflict recovery state and a shared write-error handler. The existing write-then-refresh behavior
is unchanged.

An interactive React test uses synthetic HTTP responses: an edit receives a 409, remains visible
through list refresh and declined discard, and is replaced only after discard and selection of the
refreshed auction. Save is disabled while the conflict is unresolved. The test uses jsdom and the
actual editor and controls. It passed against the existing editor before the refactor and is a
behavior-preserving regression test; initial test-harness failures were environment setup errors.

On the working tree, `npm.cmd run test:staff-web` passed all 23 tests, including the new editor
test; `npm.cmd run typecheck:staff-web`, `npm.cmd run build:staff-web`, targeted ESLint, and
`git diff --check` passed. The test emitted a React key warning and the build retained its existing
large-chunk advisory. Installing the jsdom development dependency reported five npm audit findings;
they were not investigated in this slice. A real browser and deployed verification remain separate.
