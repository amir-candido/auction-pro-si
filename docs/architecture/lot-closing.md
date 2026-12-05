# Lot closing

A due lot with an accepted bid becomes sold; a due lot without one becomes passed. Closing must be
idempotent, safe to retry and consistent with bids, extensions, withdrawal and winning counts.
Closing state, the outcome and required audit and outbox effects belong in the same transaction;
email is delivered separately and failure must not undo the outcome.

The accepted auction-row locking direction must be coordinated with bid decisions and other
participating changes. A closing decision must use fresh state and deadline information after the
relevant locks; it must observe a bid decided before the deadline that commits after it. The detailed
lock order, worker selection interface, bounded progress and retry protocol require review.

The [combined replay and worker review](../evidence/004-bid-replay-and-close-selection/combined-review-2026-12-03.md)
links a proposed selection strategy and its unresolved scan, privilege and capacity questions.

Use narrowly privileged workers. Make failed or stuck finalizing work visible to operators; safely
retry without duplicate outcomes. Test sold and passed cases, bid-versus-close ordering, lock waits,
soft-close extensions, rollback, duplicate attempts, worker failure and recovery using synthetic
data and real concurrent transactions. Both individual and shared close modes are required.

The new closing implementation does not yet exist. See the [product spec](../../specs/001-first-release/spec.md)
for acceptance requirements.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.
