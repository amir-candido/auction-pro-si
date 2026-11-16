> **Task:** 13 - Connect the staff lot list.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-16-staff-lot-preparation-review.md`, `docs/evidence/2026-11-16-cloudscape-auctions.md`, and `docs/evidence/2026-11-15-local-synthetic-identity-progress.md`. Inspect existing staff lot API contract, authenticated auction view, prototype and focused tests surgically.

## Outcome and scope

An authorized synthetic staff user can open the Lots tab of the selected auction and see its server-backed lot list in the Cloudscape design. Advance C02, C05 and C13 without claiming acceptance. Use the existing selected tenant, auction and GET endpoint; show only returned fields, with loading, empty, denied and unavailable states. Reset or cancel stale requests on tenant/auction changes and provide explicit refresh without polling. Preserve the auction overview and draft-create entry. Do not expose create, import, edit, publication, opening or prototype-only bid metrics; these require separate review. No changes to staff access, API routes, auth, database, schema, lifecycle or infrastructure are authorized.

## Verification and handoff

Add focused contract and state/race tests including tenant/auction isolation, empty, denied and failures; run staff tests, typecheck and build. Review the actual connected UI using a dedicated synthetic local cluster and approved bypass with empty and populated auctions, selection changes, denial/failure and explicit refresh; document fixtures, results and cleanup. If browser control is unavailable, record the limitation without claiming verification. Preserve the outstanding Task 09 and Task 11 checks. Update dated evidence and short status, select the next dependency-ready task, run `npm run docs:status-check`, and commit after checks pass.
