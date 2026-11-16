> **Task:** 14 - Make the bidder lot snapshot refresh safe.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/evidence/2026-11-16-connected-screen-plan.md`, and `apps/bidder-web/README.md`. Inspect bidder lot page, its public snapshot loader, demo mode and focused tests surgically.

## Outcome and scope

A bidder viewing a lot can explicitly refresh its public snapshot and see when a refresh fails or the displayed data is stale or unavailable. Replace the existing 15-second network refresh on the newer lot page; do not add polling or WebSockets. Preserve countdown rendering without treating the browser clock as bid authority. Keep demo and API behavior clearly distinct; do not enable real registration or bidding or alter identity, API routes, auction rules, database, infrastructure or SSE. Do not suggest an old snapshot authorizes a bid. Advance C10 without claiming live-update acceptance.

## Verification and handoff

Add focused tests for explicit refresh, failed recovery, stale indication and out-of-order responses as appropriate; run bidder build and relevant tests. Review both demo and API-mode actual UI locally with synthetic data, including failure and recovery; record setup and cleanup. If browser control is unavailable, record the limitation without claiming verification. Preserve Task 09, 11 and 13 outstanding browser checks. Update dated evidence and short status, select the next dependency-ready task, run `npm run docs:status-check`, and commit after checks pass.
