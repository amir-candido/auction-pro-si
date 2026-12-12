# Historical proposal 24: Provide operational queues, monitoring and restricted exports

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

## Refined proposal: Operational visibility for each journey

The owner chose smaller issues alongside the journeys they support, rather than one broad
implementation issue for this proposal. Refine each queue, metric or export with its owning
journey and preserve the full critical-path coverage required by AGENTS.md.
Each journey requiring email also owns acceptance of its visible failed-delivery state, using the
shared [sending and retry capability](../deliver-and-monitor-auction-notifications/README.md).
The owner also chose to include critical-path instrumentation in the issue introducing that path;
separate staff queues and exports are appropriate when they have distinct, reviewable outcomes.

Blocked by: [Staff access and audit matrix](../../../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read) and each observed capability;
    create smaller issues alongside those slices. Authorized staff can act on relevant failures
    and provider support sees restricted operational information. Accept when each selected queue,
    metric or export is actionable and its alternate paths enforce field restrictions. Seam:
    role/redaction tests and injected failures. Cover the critical paths in AGENTS.md over the
    resulting slices, rather than treating one generic dashboard as complete coverage.
