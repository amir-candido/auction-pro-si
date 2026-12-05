# Historical proposal 17: Handle ordinary schedule changes and withdrawal

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#15](https://github.com/amir-candido/auction-pro-si/issues/15). Implementation proposals in this folder remain unpublished.

The owner chose separate postponement and withdrawal issues. Their exact dependencies remain
proposed for review against the transaction protocol.

## Refined proposal: Discover exceptional auction interventions

The owner chose a separate discovery issue for exceptional interventions, including cancellation
after bidding opens and material changes that could make bids unfair. Review their effects,
permissions, audit, notifications and unresolved owner decisions. Accept when the decisions and
proposed test scenarios are recorded for review. Seam: worked intervention and concurrent auction
scenarios. No exceptional behavior is authorized by this proposal.

## Refined proposal: Postpone an open lot or group

Staff postpone an open lot or group with a reason, audit and bidder-visible effect. Accept when
shortening and reopening are denied. Proposed blockers: reviewed
[transaction protocol](../review-bid-close-and-revocation-transaction-protocol/README.md),
[schedule](../configure-and-review-an-auction-schedule/README.md) and applicable bid/close
integration. Seam: database deadline races, authorization and audit tests.

## Refined proposal: Withdraw an open lot

Staff withdraw an open lot with a reason and audit; winning counts update transactionally and the
lot cannot be automatically awarded. Proposed blockers: reviewed
[transaction protocol](../review-bid-close-and-revocation-transaction-protocol/README.md)
and applicable bid/close integration. Seam: database races, authorization, audit and count tests.
