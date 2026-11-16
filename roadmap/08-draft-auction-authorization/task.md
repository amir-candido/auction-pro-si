> **Task:** 08 - Review-gated draft auction authorization.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-15-staff-auction-preparation-review.md`. Inspect the existing create route, authorization helpers, tenant context and relevant API tests surgically.

## Outcome and gate

Subject to explicit human approval of the proposed role matrix and the staff-authorization change in the review, enforce the approved roles on existing draft-auction creation before any write and prove the boundary with focused integration tests. If approval is absent or the approved scope is unclear, stop for review. The suggested policy permits account owners and auction managers and denies finance staff and support operators; this is a proposal, not an existing guarantee.

## Boundaries

Keep the selected tenant, identity checks, transaction, RLS and the two existing audit events intact. Do not alter authentication middleware, API route exposure, schema, policies, grants, lifecycle rules, infrastructure or unrelated staff permissions. Do not implement the create UI in this task. If a required change crosses another hard stop, prepare it for review first.

## Verification and handoff

Against a dedicated disposable cluster, test both allowed roles, both denied active roles, inactive/missing membership, cross-tenant and missing credentials; prove denied attempts make no auction, settlement configuration or audit changes. Exercise success, rollback and existing audit behavior. Run relevant existing tests and report skips. Record evidence without secrets, remove only task-created resources, update the handoff and next task, run `npm run docs:status-check` and propose a commit message.
