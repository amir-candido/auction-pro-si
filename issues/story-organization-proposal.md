# Story organization proposal

Status: accepted by the owner on 2026-12-08; initial local story routers are created. Folder names are stable story identifiers, not GitHub
issue numbers. Links identify starting points for refinement; linked drafts and reviews do not
authorize implementation. A story may need multiple implementation issues, and shared reviews may
inform several stories. GitHub remains the tracker for published issues.

The numbered stories below refer to the current [first-release journeys](../specs/001-first-release/spec.md#actors-and-journeys).
Stable identifiers are established in that spec. Reconcile each destination and update incoming links as work is refined. Review existing records rather than treating this mapping as an exhaustive
list of contracts or dependencies.

| Story folder | Existing implementation context | Relevant review starting points |
| --- | --- | --- |
| `story-001-manage-staff-accounts` | [Staff accounts](deferred/story-001-manage-staff-accounts/context/manage-staff-accounts-and-audit/README.md) | [Staff access](../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read) |
| `story-002-prepare-and-publish-an-auction` | [Publication](../docs/architecture/frontend-and-api.md#auction-publication), [catalogue](shared/prepare-sellers-lots-and-catalogue/README.md), [schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Publication spec](../docs/architecture/frontend-and-api.md#auction-publication), [schedule review](../docs/architecture/scheduling.md#staggered-schedules-and-soft-close) |
| `story-003-assign-sellers-and-order-lots` | [Catalogue](shared/prepare-sellers-lots-and-catalogue/README.md) | [Seller settlement](../docs/architecture/finance.md#seller-settlement) |
| `story-004-configure-auction-schedules` | [Schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Schedule review](../docs/architecture/scheduling.md#staggered-schedules-and-soft-close) |
| `story-005-browse-published-auctions` | [Publication](../docs/architecture/frontend-and-api.md#auction-publication), [catalogue](shared/prepare-sellers-lots-and-catalogue/README.md) | [Publication spec](../docs/architecture/frontend-and-api.md#auction-publication), [freshness review](../docs/architecture/live-updates.md#bidding-freshness) |
| `story-006-submit-auction-registration` | [Registration and proof](story-006-submit-auction-registration/context/register-a-bidder-with-accepted-terms/README.md), [registration read](shared/protected-registration-read/README.md) | [Identity](../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read), [proof security](../docs/architecture/identity-and-proof.md#private-deposit-proof), [notifications](../docs/architecture/notifications.md#email-and-notification-delivery) |
| `story-007-understand-registration-readiness` | [Registration readiness](shared/review-registration-and-communicate-readiness/README.md), [registration read](shared/protected-registration-read/README.md) | [Identity](../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read), [notifications](../docs/architecture/notifications.md#email-and-notification-delivery) |
| `story-008-review-bidder-registrations` | [Registration readiness](shared/review-registration-and-communicate-readiness/README.md) | [Staff access](../docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read), [proof security](../docs/architecture/identity-and-proof.md#private-deposit-proof), [notifications](../docs/architecture/notifications.md#email-and-notification-delivery) |
| `story-009-understand-bidding-position` | [Bidding view and freshness](shared/show-authoritative-bidding-state-and-freshness/README.md) | [Freshness](../docs/architecture/live-updates.md#bidding-freshness) |
| `story-010-submit-and-recover-a-bid` | [Bid decision and replay](story-010-submit-and-recover-a-bid/context/submit-and-safely-replay-a-bid/README.md) | [Bid replay](../docs/architecture/bidding-and-closing.md#bid-decision-replay), [transaction review](../docs/architecture/database.md#transaction-schema-locks-and-privileges), [freshness](../docs/architecture/live-updates.md#bidding-freshness) |
| `story-011-follow-bidding-and-extensions` | [Bidding view and freshness](shared/show-authoritative-bidding-state-and-freshness/README.md), [soft close](shared/apply-soft-close-extensions/README.md) | [Freshness](../docs/architecture/live-updates.md#bidding-freshness), [schedule review](../docs/architecture/scheduling.md#staggered-schedules-and-soft-close) |
| `story-012-configure-soft-close` | [Soft close](shared/apply-soft-close-extensions/README.md), [schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Schedule review](../docs/architecture/scheduling.md#staggered-schedules-and-soft-close), [transaction review](../docs/architecture/database.md#transaction-schema-locks-and-privileges) |
| `story-013-postpone-open-lots` | [Schedule changes and withdrawal](shared/handle-ordinary-schedule-changes-and-withdrawal/README.md) | [Schedule review](../docs/architecture/scheduling.md#staggered-schedules-and-soft-close) |
| `story-014-withdraw-open-lots` | [Schedule changes and withdrawal](shared/handle-ordinary-schedule-changes-and-withdrawal/README.md) | [Transaction review](../docs/architecture/database.md#transaction-schema-locks-and-privileges), [notifications](../docs/architecture/notifications.md#email-and-notification-delivery) |
| `story-015-close-lots-reliably` | [Close due lots](story-015-close-lots-reliably/context/close-due-lots-reliably/README.md) | [Closing-worker review](../docs/architecture/bidding-and-closing.md#closing-worker-selection-and-retry), [transaction review](../docs/architecture/database.md#transaction-schema-locks-and-privileges) |
| `story-016-issue-winner-invoices` | [Invoices](shared/issue-and-view-winner-invoices/README.md) | [Invoicing and payment](../docs/architecture/finance.md#invoicing-and-external-payment-records) |
| `story-017-view-invoices-and-balances` | [Invoices](shared/issue-and-view-winner-invoices/README.md), [payments](shared/record-buyer-payments-deposits-and-refunds/README.md) | [Invoicing and payment](../docs/architecture/finance.md#invoicing-and-external-payment-records), [notifications](../docs/architecture/notifications.md#email-and-notification-delivery) |
| `story-018-record-buyer-payments` | [Payments and deposits](shared/record-buyer-payments-deposits-and-refunds/README.md) | [Invoicing and payment](../docs/architecture/finance.md#invoicing-and-external-payment-records) |
| `story-019-follow-up-on-invoices-and-deposits` | [Payments and deposits](shared/record-buyer-payments-deposits-and-refunds/README.md), [operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Invoicing and payment](../docs/architecture/finance.md#invoicing-and-external-payment-records) |
| `story-020-settle-and-pay-sellers` | [Seller settlements](shared/specify-and-manage-seller-settlements/README.md) | [Seller settlement](../docs/architecture/finance.md#seller-settlement) |
| `story-021-follow-up-on-settlement-changes` | [Seller settlements](shared/specify-and-manage-seller-settlements/README.md) | [Seller settlement](../docs/architecture/finance.md#seller-settlement) |
| `story-022-manage-operational-queues` | [Operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Notifications](../docs/architecture/notifications.md#email-and-notification-delivery), [recovery](../docs/architecture/deployment-and-operations.md#recovery-and-first-client-acceptance) |
| `story-023-investigate-auction-problems` | [Operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Recovery](../docs/architecture/deployment-and-operations.md#recovery-and-first-client-acceptance) |
| `story-024-operate-and-recover-installations` | [Recovery and readiness](story-024-operate-and-recover-installations/context/demonstrate-recovery-and-first-client-readiness/README.md) | [Recovery](../docs/architecture/deployment-and-operations.md#recovery-and-first-client-acceptance) |

## Placement and migration

- Canonical, accepted rules remain in the product spec and architecture documents. Historical
  proposals, critique, review evidence and local review task routers belong under `docs/evidence/`,
  preserving their status, GitHub issue links and provenance. An accepted review does not imply
  implementation or release acceptance. Where a review evidence folder already exists, place
  related task-router material there with links adjusted; do not duplicate its decisions.
- Story folders under `issues/` route implementation and include a README, relevant reviewed
  inputs, acceptance criteria, actual tracker links and focused task files as needed. Keep shared
  implementation context linked rather than copying it into several folders. Do not invent task
  acceptance criteria or issue numbers during migration.
- Record completion for the whole story against its accepted outcome and evidence before moving
  its folder to `issues/done/`. Publication is one completed slice of broader stories 002 and 005;
  it does not alone complete their catalogue and schedule outcomes. The owner reports the browser
  journey verified; reconcile that evidence separately without assuming deployed acceptance.
- Preserve local uncommitted work, update incoming local links and the handoff, and check links after
  each move. Reconcile stale review-router text against accepted decisions and the tracker; keep
  historical records identifiable. Do not infer current GitHub status from old local files.
- Review relevant GitHub titles and relationships against current tracker state before proposing
  changes. Review-only and operational issues keep accurate outcome-oriented titles. Publish or
  change tracker issues only within the reviewed breakdown; never close an issue merely because a
  review or reorganization is complete.
