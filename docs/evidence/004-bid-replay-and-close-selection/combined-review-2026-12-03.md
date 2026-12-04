# Combined replay and closing review - 2026-12-03

This design review compares the [replay](bid-replay-review-2026-12-03.md) and
[worker selection](closing-worker-review-2026-12-03.md) proposals with
[issue #4](https://github.com/amir-candido/auction-pro-si/issues/4), read on 2026-12-03.
It does not approve the detailed protocol or authorize implementation.
The issue was closed as a completed design review on 2026-12-03; subsequent schema review,
implementation and verification remain separate work.

## Issue criteria

| Criterion | Review outcome |
| --- | --- |
| Replay identity, ownership, original result and changed payload | The proposal specifies the sequence, accepted access cases and separate snapshot. Physical policies, any future access restrictions and side-channel behavior remain to be reviewed and tested. |
| Worker selection, auction lock, retries and privileges | The proposal specifies a finite candidate snapshot, fresh locked reads, retries and narrow interfaces. Snapshot costs, actual privileges, progress targets and budgets remain to be reviewed and tested. |
| Revocation, other writers, lock order and transactions | Both proposals identify interactions and preserve the accepted auction-row direction. The SQL lock graph and complete writer, trigger, foreign-key and privilege inventory remain open. |
| Synthetic authorization, transaction and concurrency test seams | Both proposals list role-specific and independent-session schedules. No corresponding schema or tests exist yet. |
| Review outcomes and blockers for later schema and lock-graph review | Recorded below; concrete review needs schema and interface proposals. |

## Combined findings

- Global revocation must coordinate with replay's principal authorization; auction-specific
  access changes must respect the accepted protected-read ordering. Bidding ineligibility alone
  does not remove access to the bidder's historical decision. Authorize the original resource
  before disclosing a changed-payload conflict; authorize the snapshot independently. The
  proposed statement snapshot and predicates still need a concrete RLS and function review.
- New bids and close decisions coordinate on the auction row; replay is a protected read, not a
  new bid or close. Verify request-key waits, principal locks, policy functions and implicit locks
  do not introduce a reverse edge with auction writers. Closing rereads state and deadline after
  acquiring the auction lock.
- Selection offers no reservation. Each proposed pass processes a finite snapshot, then starts
  again; new or changed candidates are reconsidered on later passes. Test snapshot resource use,
  recurring pass completion, retries and actual throughput under the agreed workload. Repeated
  crashes, lock unavailability and overload can still prevent progress; no latency guarantee is
  established by this design review.
- Resolve unknown commit outcomes by rechecking durable state through the appropriate authorized
  or worker interface. Preserve idempotency and required audit and notification effects on both
  paths. The worker must not gain general access to bid results.

## Next concrete review

Prepare a schema and interface proposal covering immutable identities and keys; retained bid
requests and decision data; auction, lot and shared-group deadline relationships; ownership and
access predicates; worker selection and close interfaces; RLS, grants and function ownership;
and effect identities and constraints. Enumerate participating writers and explicit and implicit
locks, including policies, triggers, indexes, foreign keys and audit/outbox effects. Review the
resulting lock graph and runtime-role privileges together. Design the snapshot implementation and
retry budgets and agree workload and latency targets before capacity acceptance.

Force the synthetic concurrent schedules in both proposals against the eventual schema, including
revocation, bid versus close, deadline changes, duplicate workers, rollback, unknown commit and
candidate changes during passes. No safe implementation, bounded worker progress or capacity claim is supported
until the relevant checks run.

## Workflow trial

The handoff and numbered tasks routed the review to relevant context without loading the historical
handoff. GitHub criteria were available after approved network access. The proposals and review are
linked from the handoff and canonical documents; the tracker remains authoritative for issue
status. The trial did not expose a need for a new status checker, reading-order file or solutions
store. This does not prove links or status will stay correct. Documentation review and
`git diff --check` are the applicable checks; no PostgreSQL, concurrency, privilege or capacity
tests ran.
