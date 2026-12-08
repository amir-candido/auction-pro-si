# Issue #4: Bid replay and closing-worker selection

GitHub issue: [#4](https://github.com/amir-candido/auction-pro-si/issues/4). Its body and acceptance
criteria were read during tracker reconciliation on 2026-12-03. This local task breakdown is a
draft; the issue remains the tracker and its acceptance criteria govern the review.

## Outcome and scope

Review the authorization contract for bid-request replay and the selection and retry contract for
closing workers. Identify decision points, concurrency and privilege boundaries, and evidence needed
before implementation. This design review does not authorize building the API, database or bid engine.
The detailed transaction and lock protocol remains under review.

## Proposed tasks

1. [Bid replay authorization](01-bid-replay-authorization.md)
2. [Closing-worker selection](02-close-worker-selection.md)
3. [Review and reconcile](03-review-and-reconcile.md)

These tasks address the issue's criteria for replay, worker progress, interactions, test seams and
review outcomes. They are proposed, not completion claims or a substitute for those criteria.
The owner chooses the next work; consult [handoff.md](../../../../handoff.md) for current direction.
