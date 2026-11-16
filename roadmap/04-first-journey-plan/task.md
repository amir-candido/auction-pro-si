> **Task:** 04 - Define the first integrated auction journey and implementation slices.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `roadmap/roadmap.md`, `roadmap/capability-acceptance-matrix.md`, `docs/decisions/single-instance-extraction-inventory.md`, and the task 01-03 evidence and review artifacts. Read relevant product and transaction specifications and actual application wiring surgically.

## Outcome and capability links

Define a demonstrable, synthetic-data staff-to-bidder journey and small dependency-ordered implementation tasks. Advance planning for C04-C09 and C13; account for C10-C12 without claiming their acceptance. This is a planning task, not authorization to implement restricted changes.

## Work

1. Trace actual, wired staff and bidder interfaces, API and database paths against baseline evidence. Distinguish prototype/demo behavior from authenticated, durable operations. Map a minimal journey from authorized auction and lot preparation through registration, terms, readiness, an accepted or correctly rejected bid, and effective close/outcome. Preserve existing engine transaction boundaries and finalizing behavior.
2. Identify prerequisites and missing pieces, including identity decisions, test fixtures, proof/deposit handling where required by the chosen scenario, close worker operation and live-state recovery. Do not make approval, proof or eligibility checks optional merely to simplify the demonstration. Identify safe explicit refresh or stale behavior until reviewed SSE exists, without introducing periodic client polling as the target design.
3. Decompose the journey into small vertical tasks with observable user outcomes, dependencies, capability IDs, permitted scope, review gates, tests (including negative authorization, tenant and auction-critical cases) and browser/database evidence. Explain how each increment remains safe before the next exists. Preserve existing legacy paths until their reviewed replacements are verified.
4. Identify the separately reviewed worker and SSE design/implementation tasks and their ordering relative to journey increments; include committed-event delivery, failure visibility and recovery as acceptance concerns. Keep the existing SSE proposal as a source of requirements rather than assuming its open design questions are resolved.
5. Record exclusions, blockers, unknowns and decisions, including unresolved SES delivery and paused settlement. Propose the next implementation task only if prerequisites and required reviews are satisfied; otherwise identify the next decision or review needed.

## Completion and handoff

A dated plan links evidence and defines an increment that can be reviewed and verified, with no unsupported claim of capability acceptance. Update `docs/CURRENT_STATUS.md` to the next dependency-ready task, and run `npm run docs:status-check`. Any changes to authentication, route exposure, workers, outbox, infrastructure or auction-critical boundaries require the applicable prior review.
