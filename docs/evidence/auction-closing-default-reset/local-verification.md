# Reset auction closing defaults: local evidence

Date: 2026-12-22. State: uncommitted working tree. The owner asked to proceed with the
remaining form work after reporting a successful synthetic browser check of the earlier slice.
The confirmed staff-editor seam covers this bounded UI behavior.

The editor asks for confirmation, fetches the current business settings, and replaces only the
closing fields as unsaved edits. Cancelling or a failed settings read preserves the form. The
action is unavailable after a published auction opens or during an editor conflict.

Red: `node --experimental-strip-types --test apps/staff-web/tests/auction-editor.test.ts`
failed because `Reset closing rules to defaults` was missing. The same focused command passed
after implementation. The editor test covers cancellation, newly changed defaults and a failed
settings read. `npm.cmd run test:staff-web` passed all 25 tests; `npm.cmd run
typecheck:staff-web`, targeted ESLint and `git diff --check` passed. The staff suite reported
existing React missing-key warnings.

The owner-reported browser check applies to the preceding form and save slice. A synthetic browser
check of this new reset action remains to be done. Bid and close enforcement and the wider closing
models remain separate work.
