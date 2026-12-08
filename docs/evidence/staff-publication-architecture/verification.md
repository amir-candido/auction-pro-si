# Staff publication architecture verification

2026-12-07. Working-tree implementation; no commit or deployed release. Synthetic test data only.
The owner accepted the architecture and implementation, including session, typed client and
publication workflow. See the [task](../../../issues/drafts/staff-publication-architecture/README.md)
and [architecture](../../architecture/code-architecture.md#staff-application-architecture).

Observed defects: the original screen could discard unsaved edits when selecting an auction, show an
empty list while loading or after failure, and report a completed create as failed when its refresh
failed. A write could race with further screen actions. Proposed and implemented: confirmation,
explicit list and pending state, separate write/refresh outcomes and conflict recovery. These are
implemented; the refresh outcome has an automated regression test. The visual interaction and
unsaved-change defects remain pending browser verification and must not be described as fully verified.

TDD red evidence: the first publication-client test failed with `ERR_MODULE_NOT_FOUND` before the
client existed; the session mismatch test failed with `ERR_MODULE_NOT_FOUND` before the session
existed; the write/refresh regression test failed with `ERR_MODULE_NOT_FOUND` before the workflow
operation existed. Each passed after implementation. Other tests were added for contract coverage.

Checks:

- `npm run test:staff-web`: session state mismatch and cleanup, PKCE exchange and 401, logout URL,
  typed client operations and conflict mapping, validation guidance, successful write followed by
  failed refresh, and failed write without refresh.
- `npm run typecheck:staff-web`: passed.
- `npm run build:staff-web`: passed; Vite reported chunks larger than 500 kB.
- `npx eslint apps/staff-web/src/staff-session.ts apps/staff-web/src/staff-app.tsx apps/staff-web/src/staff-entry.tsx apps/staff-web/src/publication.tsx apps/staff-web/src/publication/*.ts`: passed.
- `git diff --check`: passed for tracked changes.

The tests do not render Cloudscape controls or exercise browser navigation, selection, confirmation,
pending controls, conflict recovery or the complete sign-in/publication journey. Those UI behaviors
are implemented but require the existing deferred synthetic browser exercise before verification is
claimed. Real Cognito behavior, logout/revocation timing, proxy and deployed acceptance remain
separate user-operated checks. The managed-login logout redirect alone does not revoke tokens.
No database or API behavior changed. No commit was made.
