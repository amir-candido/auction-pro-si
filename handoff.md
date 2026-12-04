# Current handoff

## Current objective and authorization

The project is restarting its Express API and database while retaining the bidder and staff web
previews. No new backend or database has been built. The owner has instructed us not to build them
yet. Use synthetic data and retain the safeguards and scope in [AGENTS.md](AGENTS.md).

## Current work

The owner selected the original 25-item first-release issue proposal for local drafting. Its
numbered folders are under [issues/](issues/); their numbers are proposal identifiers, not GitHub
issue numbers. The [tracker reconciliation](docs/evidence/cross-cutting/first-release-proposal-reconciliation-2026-12-03.md)
identifies overlap with closed issues #3–#5. The proposal READMEs contain refined outcomes,
dependencies, acceptance criteria and testing seams for owner review. Next review their granularity
and blockers before publication; implementation requires separate direction.
Creating the folders does not authorize backend work.

The owner selected workflow and context management improvements. The ordered
[workflow plan](docs/dev-workflow.md#workflow-improvement-plan) records the intended approach;
numbered local issue task folders are described in the
[routing convention](docs/dev-workflow.md#local-issue-task-folders). This handoff was consolidated
from its historical record. A bounded workflow trial and review have been recorded below.
The tracker reconciliation checked repository identity and the available issue records; its
[point-in-time evidence](docs/evidence/cross-cutting/handoff-reconciliation-2026-12-03.md) records
the result. The local issue task folder is not yet published to GitHub.

The owner selected the draft [bid replay authorization review](issues/004-bid-replay-and-close-selection/01-bid-replay-authorization.md)
as a workflow trial. Its [proposed contract and trial findings](docs/evidence/004-bid-replay-and-close-selection/bid-replay-review-2026-12-03.md)
record the review; no implementation is authorized. The owner accepted the two replay access
decisions in the [decision record](docs/architecture/decisions.md#bid-replay-access---2026-12-03).
The owner selected closing-worker review;
its [proposed contract](docs/evidence/004-bid-replay-and-close-selection/closing-worker-review-2026-12-03.md)
and [combined review](docs/evidence/004-bid-replay-and-close-selection/combined-review-2026-12-03.md)
are recorded as proposals. The next candidate is a concrete schema, interface and lock-graph
review, subject to the owner's direction; no backend implementation is authorized. Issue #4
was closed as a completed design review on 2026-12-03. Implementation and capacity verification
remain outstanding.

## Standing direction

- The owner chooses whether to resume the architecture critique interview; do not resume it
  automatically. Accepted decisions are in the [decision record](docs/architecture/decisions.md).
- Respect the owner's instruction in the [historical handoff](docs/evidence/cross-cutting/handoff-history-2026-12-03.md)
  concerning previously deferred preview work; revisit it only when the owner raises it.
- Deployed AWS operations remain user-operated by default under [AGENTS.md](AGENTS.md).

## Reference

The [first-release spec](specs/001-first-release/spec.md) and relevant
[architecture contracts](docs/architecture/Architecture.md) are authoritative for accepted product
and technical direction. The [historical handoff](docs/evidence/cross-cutting/handoff-history-2026-12-03.md)
preserves prior evidence and chronology; its old status and next actions are not current instructions.
