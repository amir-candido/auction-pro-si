> **Task:** 10 - Plan the connected staff and bidder screens.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `roadmap/roadmap.md`, `roadmap/capability-acceptance-matrix.md`, and `roadmap/04-first-journey-plan/task.md`. Inspect the existing staff and bidder applications, their request contracts, and relevant prior journey evidence surgically.

## Outcome

Identify the work needed to connect the new Cloudscape staff design and the bidder screens to the existing application. Produce a small, ordered set of implementation tasks for a synthetic-data auction journey that the user can inspect locally in a browser. This task is a review and planning task; it does not authorize implementation.

## Work

1. Locate the Cloudscape staff design, the authenticated staff app, and the bidder screens. Record how each is started and viewed locally. Identify which screens use real server data and which use demo or prototype state.
2. Trace the existing interfaces and API contracts needed for staff auction and lot preparation, bidder catalogue and registration, readiness, bidding, and closing. Identify missing connections and prerequisites without assuming an existing backend path is complete or accepted.
3. Propose small, dependency-ordered tasks with a visible user outcome, relevant capability IDs, permitted scope, tests, and local browser review. Preserve the Cloudscape design as the intended staff experience and identify how the user can view each meaningful increment with synthetic data.
4. Identify decisions and reviews needed for identity, authorization, auction-critical logic, workers, and live updates. Until reviewed SSE is available, propose safe explicit refresh and visible stale-state behavior without periodic client polling. Do not weaken eligibility, proof, tenant isolation, or audit requirements to simplify the journey.
5. Record dependencies and limitations, including any parts of draft creation needed for the journey. Keep Task 09's outstanding browser, persistence/audit, and client interaction checks deferred until after the screens are connected; do not represent them as passed.

## Completion and handoff

Record the findings and proposed tasks in a dated evidence or planning document. Select the next dependency-ready task in `docs/CURRENT_STATUS.md`, keeping its startup reads limited to `AGENTS.md`, the status file, and that next task. Run `npm run docs:status-check` and propose a commit message. Any implementation or high-risk change remains subject to its own scope and required reviews.
