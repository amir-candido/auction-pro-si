# AuctionPro delivery roadmap

This roadmap proposes a route to a first-client release. Implementation, deployment and acceptance of client data each require the applicable authorization and reviews. [Current status](../docs/CURRENT_STATUS.md) selects the active task and records risks. The [capability acceptance matrix](capability-acceptance-matrix.md) defines release evidence. Canonical product, transaction, security and deployment decisions remain authoritative.

## Release objective

One auction business can prepare and run a timed auction, evaluate bidder readiness, accept and close bids correctly, explain decisions and outcomes, and detect and recover from operational failures. The first release includes the staff and bidder journeys necessary for that outcome. Settlement remains paused and requires a separate scope and acceptance decision.

## Milestones and dependencies

| Milestone | Outcome and exit gate | Matrix |
| --- | --- | --- |
| M0: Local baseline | In an isolated synthetic environment, document reproducible installation, PostgreSQL migration and role setup; run applicable builds and tests, record failures and skips, and demonstrate existing paths. Inventory gaps. | C01–C03 |
| M1: Reviewed integration design | Review identity and host trust, session and stream authorization, worker scheduling, event delivery and single-instance security. Resolve blockers and obtain reviews required by AGENTS.md before implementing affected boundaries. | C02, C04, C10–C12, C14 |
| M2: Working auction journey | Incrementally connect actual staff and bidder interfaces. Demonstrate preparation, registration, readiness, bidding and closing with synthetic data and negative cases. Apply reviewed SSE and worker adaptations as dependencies become available. | C04–C11, C13 |
| M3: Synthetic operational pilot | With separate authorization, verify installation, worker failures, email, monitoring, backup and restore, upgrade and load envelope in a disposable environment. Complete database migration review. | C03, C10–C17 |
| M4: First-client release | Approve the operating envelope, security and privacy arrangements, support ownership, recovery targets and release evidence; complete onboarding and a go/no-go review. | C01–C18 |

M0 precedes implementation of the [SSE proposal](sse-live-updates/task.md). M1 decisions inform that work; its implementation and journey integration can proceed in small reviewed slices. Evidence for M2 and M3 may accumulate incrementally. Each milestone passes when its applicable criteria are met. Scheduled server-side workers remain necessary.

## Current and subsequent work

The immediate priority is to connect the new Cloudscape staff design and bidder screens, with local browser review. [Task 10](10-connected-screen-inventory/task.md) inventories the existing screens and plans the implementation increments. The remaining [Task 09](09-staff-draft-auction-ui/task.md) checks are deferred until after the screens are connected; any draft-creation dependency should be identified during that inventory.

The numbered tasks are ordered planning starting points, not automatic authorization to bypass dependencies or review gates. Task 02 may adjust their sequence based on baseline evidence. The matrix remains the capability acceptance checklist; completing a task does not by itself accept a capability.

1. [Establish and record the clean local baseline](01-local-baseline/task.md) with synthetic data.
2. [Triage baseline evidence and sequence next work](02-baseline-triage/task.md).
3. [Review isolation, identity and authorization boundaries](03-isolation-identity-review/task.md).
4. [Define the first integrated journey and implementation slices](04-first-journey-plan/task.md).

Develop bounded worker, SSE, integrated-journey and operational tasks as their prerequisites and review scopes become clear. Prepare and review the single-instance environment, then rehearse synthetic operation and recovery under the deployed-verification rules. Resolve SES delivery separately. Complete release acceptance and obtain explicit first-client approval.

## Decisions and planning controls

Before committing to real auctions, decide production account and region; per-client resource and credential isolation; domains and identity; support and data access; retention and offboarding; acceptable data loss and recovery time; operating hours and incident response; capacity and cost. The proposed 15-minute data-loss and four-hour recovery targets are candidates awaiting approval. The $50 per-client monthly infrastructure target requires a measured estimate. Record decision owners and dates when assigned.

Create tasks just in time with a user outcome, scope, dependencies, review gates, tests and evidence. Review the matrix at each milestone, linking dated results and assigning owners where available. Accept each capability against its complete evidence criteria. Establish delivery dates once the baseline and first integrated journey support an estimate.
