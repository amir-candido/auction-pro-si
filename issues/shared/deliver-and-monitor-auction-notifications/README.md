# Historical proposal 18: Deliver and monitor auction notifications

**Status:** Historical local proposal. Its original number was a proposal identifier, not a GitHub issue number.
The tracker, acceptance criteria, dependencies and testing seams must be reconciled and reviewed
before publication or implementation. Creating this folder does not select or authorize work.
See the [first-release spec](../../../specs/001-first-release/spec.md) and [handoff](../../../handoff.md).

These outcomes, acceptance criteria, dependencies and testing seams are proposed for owner review.

Published design/discovery issue: [#14](https://github.com/amir-candido/auction-pro-si/issues/14). The first notification implementation slice is published as [#21](https://github.com/amir-candido/auction-pro-si/issues/21); [#20](https://github.com/amir-candido/auction-pro-si/issues/20) tracks SES failure follow-up verification.

## Refined proposal: Review notification delivery design

The owner chose a separate review before implementing reusable sending and retry. Review durable
notification intent, transaction boundaries, retries, failure visibility and applicable permissions.
Accept when unresolved decisions and synthetic failure and retry scenarios are recorded for
review. Seam: business-transaction and worker failure scenarios; no email is sent inside bid,
close, withdrawal or proof-review transactions.

## Refined proposal: Auction notification delivery

The owner chose a reusable sending and retry issue, with each email-requiring journey responsible
for making its own failed-delivery state visible. The exact shared interface and dependencies need
review; do not introduce a circular dependency between delivery capability and its first consumer.

Blocked by: a reviewed delivery contract. Accept when sending and retry can serve a triggering
journey and failures cannot undo business outcomes. Each consuming issue must require visible
failed-delivery state for its email. Seam: transactional effects and worker tests with simulated
delivery failure; no email inside business transactions.
