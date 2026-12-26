# Auction soft-close configuration: local evidence

Date: 2026-12-22. State: uncommitted working tree; synthetic data and disposable PostgreSQL
fixtures. Owner confirmed the editor, authenticated API and database seams.

The form copies the business defaults into a new auction, permits changes, and displays a
shared-deadline summary. The authenticated API stores nullable settings, rejects invalid values,
and returns the saved values to staff. PostgreSQL checks the configuration, restricts writes to
the staff operation, audits changes and prevents ordinary edits to rules or the bidding start
after a published auction opens. Existing clients may omit the three fields to retain values.

Test-first observations:

- `npm.cmd run test:staff-web` failed with the new editor assertion: the trigger-window input was
  absent. The focused editor test passed after the inputs and defaults were added.
- `node --experimental-strip-types --test apps/staff-web/tests/auction-editor.test.ts` failed
  because the saved request omitted the window, then passed after adding the fields.
- `node --test apps/api/tests/draft-lots-http.test.ts` returned 400 instead of 201 for settings in
  the create request, then passed after API parsing and migration 024 were added.
- The editor test failed when a duration shorter than the window was accepted, then passed after
  guidance was added. It also failed on the missing rule summary, then passed with the summary.
- The API test initially returned 400 instead of the expected 409 when moving an already-open
  published start; the database opening lock now rejects it and the focused test passes.

Verification:

- `node --test apps/api/tests/draft-lots-http.test.ts`: passed, including persistence, invalid
  values, database constraint, audit and rollback on audit failure, post-opening lock, inactive
  staff and direct-write denial.
- `node --test --test-name-pattern="soft-close settings migration" apps/api/tests/draft-lots.test.ts`:
  passed; an existing synthetic auction survives the upgrade and the internal wrapper remains
  unavailable to staff.
- `node --test apps/api/tests/staff-access.test.ts`: 16 passed. The first full API run found an
  outdated expected staff projection; the test was updated to include the three nullable fields.
- `npm.cmd run test:api`: 78 passed; the added audit-rollback assertion was also run afterward in
  the focused HTTP test above.
- `npm.cmd run test:staff-web`: 25 passed. React reported existing missing-key warnings.
- `npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`, targeted ESLint and
  `npm.cmd run db-reference:check`: passed. The generated database reference was refreshed.

On 2026-12-22, the owner reported completing the synthetic browser check of the form and save flow.

Limitations: These are stored configuration values only. The bid engine, closing worker,
bidder-facing rule projection and their concurrency and enforcement tests are not implemented.
The wider form proposal requires reconciled scheduling and transaction contracts. Deployed
verification has not been performed; release acceptance is separate.
