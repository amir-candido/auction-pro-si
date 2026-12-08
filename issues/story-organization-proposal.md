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
| `story-001-manage-staff-accounts` | [Staff accounts](story-001-manage-staff-accounts/context/manage-staff-accounts-and-audit/README.md) | [Staff access](../docs/evidence/011-staff-access-review/initial-access-matrix.md) |
| `story-002-prepare-and-publish-an-auction` | [Publication](../docs/evidence/create-and-publish-an-auction/working-record/README.md), [catalogue](shared/prepare-sellers-lots-and-catalogue/README.md), [schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Publication spec](../docs/evidence/create-and-publish-an-auction/working-record/01-publication-spec.md), [schedule review](../docs/evidence/008-staggered-schedules/schedule-contract-review.md) |
| `story-003-assign-sellers-and-order-lots` | [Catalogue](shared/prepare-sellers-lots-and-catalogue/README.md) | [Seller settlement](../docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md) |
| `story-004-configure-auction-schedules` | [Schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Schedule review](../docs/evidence/008-staggered-schedules/schedule-contract-review.md) |
| `story-005-browse-published-auctions` | [Publication](../docs/evidence/create-and-publish-an-auction/working-record/README.md), [catalogue](shared/prepare-sellers-lots-and-catalogue/README.md) | [Publication spec](../docs/evidence/create-and-publish-an-auction/working-record/01-publication-spec.md), [freshness review](../docs/evidence/012-freshness-review/freshness-review.md) |
| `story-006-submit-auction-registration` | [Registration and proof](story-006-submit-auction-registration/context/register-a-bidder-with-accepted-terms/README.md), [registration read](shared/protected-registration-read/README.md) | [Identity](../docs/evidence/010-identity-authorization/protected-read-design-proposal.md), [proof security](../docs/evidence/013-proof-security-review/proof-security-proposal.md), [notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) |
| `story-007-understand-registration-readiness` | [Registration readiness](shared/review-registration-and-communicate-readiness/README.md), [registration read](shared/protected-registration-read/README.md) | [Identity](../docs/evidence/010-identity-authorization/protected-read-design-proposal.md), [notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) |
| `story-008-review-bidder-registrations` | [Registration readiness](shared/review-registration-and-communicate-readiness/README.md) | [Staff access](../docs/evidence/011-staff-access-review/initial-access-matrix.md), [proof security](../docs/evidence/013-proof-security-review/proof-security-proposal.md), [notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) |
| `story-009-understand-bidding-position` | [Bidding view and freshness](shared/show-authoritative-bidding-state-and-freshness/README.md) | [Freshness](../docs/evidence/012-freshness-review/freshness-review.md) |
| `story-010-submit-and-recover-a-bid` | [Bid decision and replay](story-010-submit-and-recover-a-bid/context/submit-and-safely-replay-a-bid/README.md) | [Bid replay](../docs/evidence/004-bid-replay-and-close-selection/bid-replay-review-2026-12-03.md), [transaction review](../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md), [freshness](../docs/evidence/012-freshness-review/freshness-review.md) |
| `story-011-follow-bidding-and-extensions` | [Bidding view and freshness](shared/show-authoritative-bidding-state-and-freshness/README.md), [soft close](shared/apply-soft-close-extensions/README.md) | [Freshness](../docs/evidence/012-freshness-review/freshness-review.md), [schedule review](../docs/evidence/008-staggered-schedules/schedule-contract-review.md) |
| `story-012-configure-soft-close` | [Soft close](shared/apply-soft-close-extensions/README.md), [schedules](shared/configure-and-review-an-auction-schedule/README.md) | [Schedule review](../docs/evidence/008-staggered-schedules/schedule-contract-review.md), [transaction review](../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md) |
| `story-013-postpone-open-lots` | [Schedule changes and withdrawal](shared/handle-ordinary-schedule-changes-and-withdrawal/README.md) | [Schedule review](../docs/evidence/008-staggered-schedules/schedule-contract-review.md) |
| `story-014-withdraw-open-lots` | [Schedule changes and withdrawal](shared/handle-ordinary-schedule-changes-and-withdrawal/README.md) | [Transaction review](../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md), [notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) |
| `story-015-close-lots-reliably` | [Close due lots](story-015-close-lots-reliably/context/close-due-lots-reliably/README.md) | [Closing-worker review](../docs/evidence/004-bid-replay-and-close-selection/closing-worker-review-2026-12-03.md), [transaction review](../docs/evidence/009-transaction-schema-lock-graph/interface-privilege-review.md) |
| `story-016-issue-winner-invoices` | [Invoices](shared/issue-and-view-winner-invoices/README.md) | [Invoicing and payment](../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md) |
| `story-017-view-invoices-and-balances` | [Invoices](shared/issue-and-view-winner-invoices/README.md), [payments](shared/record-buyer-payments-deposits-and-refunds/README.md) | [Invoicing and payment](../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md), [notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) |
| `story-018-record-buyer-payments` | [Payments and deposits](shared/record-buyer-payments-deposits-and-refunds/README.md) | [Invoicing and payment](../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md) |
| `story-019-follow-up-on-invoices-and-deposits` | [Payments and deposits](shared/record-buyer-payments-deposits-and-refunds/README.md), [operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Invoicing and payment](../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md) |
| `story-020-settle-and-pay-sellers` | [Seller settlements](shared/specify-and-manage-seller-settlements/README.md) | [Seller settlement](../docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md) |
| `story-021-follow-up-on-settlement-changes` | [Seller settlements](shared/specify-and-manage-seller-settlements/README.md) | [Seller settlement](../docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md) |
| `story-022-manage-operational-queues` | [Operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Notifications](../docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md), [recovery](../docs/evidence/019-recovery-acceptance-review/recovery-acceptance-proposal.md) |
| `story-023-investigate-auction-problems` | [Operational queues](shared/provide-operational-queues-monitoring-and-restricted-exports/README.md) | [Recovery](../docs/evidence/019-recovery-acceptance-review/recovery-acceptance-proposal.md) |
| `story-024-operate-and-recover-installations` | [Recovery and readiness](story-024-operate-and-recover-installations/context/demonstrate-recovery-and-first-client-readiness/README.md) | [Recovery](../docs/evidence/019-recovery-acceptance-review/recovery-acceptance-proposal.md) |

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
