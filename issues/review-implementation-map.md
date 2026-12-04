# Design reviews and implementation work

GitHub issues are the tracker. This map connects each published design review with the outcome it
supports and the currently known implementation work. A local draft is not a published GitHub
issue, an approved dependency, or authorization to implement. Several reviews inform more than
one feature. The mapping does not make all reviews prerequisites to start implementation.

| Design review | Supported feature or capability | Implementation work |
| --- | --- | --- |
| [#3](https://github.com/amir-candido/auction-pro-si/issues/3) Delivery design | Isolated preview delivery | [#5](https://github.com/amir-candido/auction-pro-si/issues/5), closed tracer; its issue records remaining delivery verification work. |
| [#4](https://github.com/amir-candido/auction-pro-si/issues/4) Bid replay and close selection | Safe bid replay and lot closing | Local proposals: [bid decision and replay](drafts/submit-and-safely-replay-a-bid/README.md), [close due lots](drafts/close-due-lots-reliably/README.md). |
| [#8](https://github.com/amir-candido/auction-pro-si/issues/8) Schedules | Configure staggered schedules and soft close | Local proposals: [configure schedules](drafts/configure-and-review-an-auction-schedule/README.md), [soft-close extensions](drafts/apply-soft-close-extensions/README.md). |
| [#9](https://github.com/amir-candido/auction-pro-si/issues/9) Transaction protocol | Correct bids, extensions and closing | Local proposals: [bid decision and replay](drafts/submit-and-safely-replay-a-bid/README.md), [soft close](drafts/apply-soft-close-extensions/README.md), [close due lots](drafts/close-due-lots-reliably/README.md). |
| [#10](https://github.com/amir-candido/auction-pro-si/issues/10) Identity | Protected bidder registration read and subsequent authenticated journeys | Local draft: [read own registration](drafts/protected-registration-read/README.md); broader journeys require their own work. |
| [#11](https://github.com/amir-candido/auction-pro-si/issues/11) Staff access | Staff role management and protected actions | Local proposal: [manage staff roles and audit](drafts/manage-staff-roles-and-audit-access-decisions/README.md); each staff journey also needs its applicable permissions. |
| [#12](https://github.com/amir-candido/auction-pro-si/issues/12) Freshness | Current bidding view and safe recovery | Local draft: [bidding view and SSE freshness](drafts/show-authoritative-bidding-state-and-freshness/01-freshness-implementation.md). |
| [#13](https://github.com/amir-candido/auction-pro-si/issues/13) Proof security | Registration with private deposit proof | Local proposal: [submit registration and proof](drafts/register-a-bidder-with-accepted-terms/README.md). |
| [#14](https://github.com/amir-candido/auction-pro-si/issues/14) Notification delivery | Reliable auction emails and visible delivery failures | Local proposal: [notification sending and retry](drafts/deliver-and-monitor-auction-notifications/README.md); each consuming journey owns failure visibility. |
| [#15](https://github.com/amir-candido/auction-pro-si/issues/15) Exceptional interventions | Safe handling of exceptional changes after bidding opens | No implementation task is defined yet; the review must establish allowed behavior and identify follow-up work. Ordinary postponement and withdrawal are separate proposals. |
| [#16](https://github.com/amir-candido/auction-pro-si/issues/16) Invoicing and payment | Winner invoices, externally recorded payments, deposits and refunds | Local proposals: [winner invoices](drafts/issue-and-view-winner-invoices/README.md), [buyer payments and deposits](drafts/record-buyer-payments-deposits-and-refunds/README.md). |
| [#17](https://github.com/amir-candido/auction-pro-si/issues/17) Seller settlement | Settlement statements and recorded external seller payments | Local proposals: [settlements and seller payments](drafts/specify-and-manage-seller-settlements/README.md). |
| [#18](https://github.com/amir-candido/auction-pro-si/issues/18) Financial corrections | Correct invoices and finalized settlements with history | Local proposals: [invoice and settlement corrections](drafts/correct-issued-financial-documents/README.md). |
| [#19](https://github.com/amir-candido/auction-pro-si/issues/19) Recovery and acceptance | Recovery exercises and first-client readiness | Local proposal: [first-client readiness](drafts/demonstrate-recovery-and-first-client-readiness/README.md); capability-specific exercises must be identified as capabilities are built. |
