# Draft auction lots - work in progress

2026-12-15, local working tree, synthetic PostgreSQL fixture.

- `node --test apps/api/tests/staff-access.test.ts`: 16 passed before the new migration was added.
- `node --test apps/api/tests/draft-lots.test.ts`: initial red, PostgreSQL 42883 because
  `auction_app.create_draft_lot` did not exist. After adding migration 014, the same test passed.

The single passing test exercises only creation of the first numbered lot through the database
function. On 2026-12-17, extending it to list the created lot first failed with PostgreSQL 42883
because `auction_app.list_draft_lots` did not exist. After adding migration 015,
`node --test apps/api/tests/draft-lots.test.ts` passed (1 test) on a fresh synthetic database.
This does not verify the complete slice, authorization denials, auditing, concurrent writes,
upgrade behavior, HTTP or staff UI. The migrations are work in progress and are not release-ready.

- 2026-12-17: extended the database journey to edit and reread a lot; `node --test
  apps/api/tests/draft-lots.test.ts` failed with PostgreSQL 42883 because
  `auction_app.edit_draft_lot` did not exist (red step).
  Migration 016 added that operation; the same command passed (1 test). This checks the
  returned edited values, not concurrent edits, audit or authorization.
- The same command passed 2 tests after adding a missing-identity listing denial; the denial
  passed on its first run against the existing authorization boundary. Inactive and unmapped
  identities, write denials and effective privileges remain to be checked.
- Edit now serializes writers on the auction row and checks the expected lot version. The stale
  sequential edit test passes; independent-session concurrency remains unverified and this
  operation is not ready for staff use.
- `npm.cmd run typecheck:api` and `git diff --check` passed on the working tree; Git reported
  a line-ending conversion warning for the migration registry.
- The versioned-edit journey initially failed with PostgreSQL 42883 because the edit operation
  did not yet accept an expected version (red step). The test also checks that a stale edit
  leaves the previously saved values intact. After updating migrations 014-016, the test command
  passed (2 tests).
- The creation/edit audit assertion passed on its first run: both events identify the staff
  actor and the rejected stale edit adds no event. Other audit and rollback cases remain open.
- The initial HTTP listing test returned 404 instead of 200 because the lot endpoint did not yet
  exist (`node --test apps/api/tests/draft-lots-http.test.ts`, red step).
  After adding the route, the same command passed (1 test).
- Extending the HTTP journey with creation returned 404 instead of 201 because POST was absent
  (red step, same HTTP test command); adding POST made the test pass.
- Extending the HTTP journey with editing returned 404 instead of 200 because PUT was absent
  (red step, same HTTP test command). After adding PUT, the HTTP test and
  `npm.cmd run typecheck:api` passed. This does not establish the complete HTTP contract.
- Additional HTTP checks for missing and unmapped identities and a blank title passed on their
  first run. Inactive staff, other invalid values and broader privilege checks remain open.
- A new saved-draft boundary assertion failed because creation accepted an unsaved version-zero
  draft (`node --test apps/api/tests/draft-lots.test.ts`, red step). Earlier creation/listing
  evidence used that unsaved fixture and did not establish the saved-draft requirement.
  After restricting the operations to saved drafts, both database tests and the HTTP journey
  passed on fresh synthetic fixtures. Listing and editing the unsaved draft still need dedicated
  denial coverage.
- The staff journey test first failed because a saved draft had no Manage lots action
  (`npm.cmd run test:staff-web`, 23 passed and 1 failed). A direct sandboxed test run could
  not resolve files through esbuild; the approved staff suite ran outside the sandbox.
  The list screen then passed the suite (24 tests). Extending the journey to create a lot
  failed at the missing Add lot control (23 passed, 1 failed; red step). After adding the
  creation form, the suite passed (24 tests), as did `npm.cmd run typecheck:staff-web`.
- Extending the staff journey to edit the newly created lot failed at the missing edit action
  (23 passed, 1 failed; red step).
- The staff suite passed (24 tests) after adding edit; the stale-edit UI assertion also passed.
  A subsequent unsaved-navigation assertion failed because Back to auction discarded the editor
  even when the user declined confirmation (23 passed, 1 failed; red step).
- The unsaved-navigation fix passed the staff suite (24 tests). A new test then demonstrated
  that a lost create response showed only the connection error and allowed a retry without
  first reloading (23 passed, 1 failed; red step).

## Current local working-tree evidence

- After the uncertain-outcome safeguard, `npm.cmd run test:staff-web` passed 24 tests. The
  staff journey uses JSDOM with the real local HTTP API, synthetic token and disposable
  PostgreSQL database to list, create and edit lots. Stale and lost-response outcomes are
  simulated at the request boundary. A real browser and deployed Cognito path were not run.
- `node --test apps/api/tests/draft-lots.test.ts` passed 7 tests, including independent sessions
  observed waiting on a lock for sequential allocation and stale edits, audit-insert failure
  rollback, draft deletion protection, effective privileges, forced RLS and synthetic upgrade.
  The new startup check passed after the recorded red step. This is not a complete lock-graph or
  audit tamper-resistance review.
- `node --test apps/api/tests/draft-lots-http.test.ts` passed with missing, unmapped and inactive
  identities, invalid amounts and title, response projection, stale edits and published-state
  denials. The published state was set directly in the synthetic fixture for these denial checks.
- `npm.cmd run test:api` passed 66 tests outside the sandbox, including the schema reference
  check. The later bidder-privilege assertions passed in the targeted database tests. The sandboxed suite
  initially failed the reference check because Docker access was denied; the outside-sandbox
  run passed. `npm.cmd run db-reference:generate` regenerated the synthetic PostgreSQL 16
  reference; the checked-in reference check passed in the API suite.
- `npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`, targeted ESLint and
  `npm.cmd run build:staff-web` passed. The build reported its existing large-chunk warning;
  React emitted key warnings during staff tests. `git diff --check` passed with line-ending
  warnings. The current evidence applies to uncommitted working-tree changes, not a commit.
- Real-browser, deployed AWS/Cognito and release acceptance checks remain open. Published lot
  access and the broader bid/close lock protocol remain separate work.
- A subsequent database test using a tabs-and-newlines-only title failed because the existing
  constraint accepted it while the API rejected it (`node --test apps/api/tests/draft-lots.test.ts`,
  6 passed, 1 failed; red step). After correcting the constraint, the database tests passed
  (7 tests); the reference was regenerated and both the API and staff suites passed again.
- The staff suite passed after the lost-response safeguard. Its connected JSDOM journey covers
  the real API and database; simulated stale and lost responses exercise UI recovery. The
  connected test initially needed asynchronous waits for HTTP and reload completion, which were
  added before its final passing run.
- A startup security test failed because disabling forced RLS on `lot` did not make
  `checkAuctionDatabases` reject the configuration (red step, `node --test
  apps/api/tests/draft-lots.test.ts`). The existing startup inventory omitted the new tables.
