# Closing configuration: local verification

Working tree, synthetic data and disposable PostgreSQL; no commit or deployment. The existing
staff editor, authenticated HTTP API and PostgreSQL authorization and migration seams apply.

The settings API test first failed because `defaultClosingType` was absent. It passed after the
settings migration and API changes. The auction HTTP test first returned 400 for explicit type
and scope, then passed after their implementation. The editor test first failed because the
closing-type control was absent, then passed after the control was added.

- `npm.cmd run test:api`: 80 passed. A subsequent focused
  `node --test apps/api/tests/settings.test.ts` passed both tests, including the later-added
  settings upgrade case.
- `npm.cmd run test:staff-web`: 25 passed. The focused
  `node --experimental-strip-types --test apps/staff-web/tests/auction-editor.test.ts` also
  passed with the later-added hard-default inheritance and save assertions. Existing React
  missing-key warnings appeared.
- `npm.cmd run typecheck:api`, `npm.cmd run typecheck:staff-web`, targeted ESLint and
  `npm.cmd run db-reference:check`: passed. The generated database reference was refreshed.
- The focused HTTP and PostgreSQL checks include invalid combinations, hard-to-soft and
  soft-to-hard saves, audit and audit-failure rollback, post-opening lock, inactive staff,
  restricted direct writes, and existing-auction upgrade. Settings upgrade preserves existing
  business values and installs the soft default.

This verifies stored staff configuration only. Publication can still accept incomplete
soft-close settings in the existing configuration-only workflow; that requires review before
operational use. Bid and closing engines, bidder projection, concurrency for auction decisions,
browser visual verification, deployment and release acceptance are outside this evidence.
# Global closing-default visibility follow-up

On the working tree, the settings screen hides the three soft-close inputs and their guidance
when the default type is hard, and displays the saved values for soft close. The staff UI test
failed before the change because those fields remained visible for hard close. After the change,
`node --experimental-strip-types --test apps/staff-web/tests/auction-editor.test.ts` passed,
`npm.cmd run test:staff-web` passed 25 tests, and `npm.cmd run typecheck:staff-web` passed.
The UI test covers loading both modes and the retained defaults; it does not exercise the
dropdown interaction in a browser. Deployed verification was not performed.

