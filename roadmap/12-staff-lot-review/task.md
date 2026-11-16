> **Task:** 12 - Review staff lot preparation for the connected journey.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-16-connected-screen-plan.md`, `docs/evidence/2026-11-16-cloudscape-auctions.md`, and `docs/evidence/2026-11-15-staff-auction-preparation-review.md`. Inspect staff lot routes, authorization, contracts, tests and prototype surgically.

## Outcome

Identify a safe, small next increment connecting staff lot preparation to the authenticated Cloudscape auction workspace. This is a review and planning task, not authorization to modify staff access, API routes, auction lifecycle or database boundaries. C05 and C13 remain unaccepted.

## Work and handoff

Trace existing lot list/create and publish/open paths, input, role enforcement, state validation, tenant isolation and audit evidence; distinguish existing tests from browser verification. Identify any required human review, including staff access and lifecycle changes, before implementation. Propose a bounded dependency-ready task with local synthetic browser review, positive and negative tests, persistence and audit evidence, and unavailable controls where needed. Preserve draft creation and the deferred Task 09 checks. Record findings in dated evidence, update status to the next task, run `npm run docs:status-check`, and propose a commit message.
