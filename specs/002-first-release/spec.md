# First-release product specification

**Version:** 0.1 draft, 2026-11-28  
**Status:** Product owner accepted version 0.1 on 2026-11-28. Acceptance of this spec is not evidence of implementation or release acceptance; the proposed testing seams and issue breakdown remain subject to review.  
**Sources:** [vision](../../docs/AuctionPro_Product_Vision.md), [recorded decisions](../../docs/architecture/decisions.md), [transition spec](../001-tenant-free-transition/spec.md) and [architecture](../../docs/Architecture.md). The detailed decisions and contracts remain authoritative; this document synthesizes them. See the [mapping and proposed issues](review.md).

## Problem and outcome

An auction business needs to run a complete timed online auction and explain its decisions, while each bidder can tell whether they can safely participate now. First-client acceptance covers setup, eligibility, bidding, outcomes, invoices, external payment records, seller settlement, staff exceptions and provider operations and recovery. The detailed acceptance evidence and several workflows remain open; this draft does not claim the existing extraction is ready.

Each client has a separate provider-operated installation and database. The product supports multiple sellers in one auction. Staff and bidders use separate identities; current permissions and ownership determine access. PostgreSQL is the durable source of auction truth.

## Actors and journeys

1. As an owner, I want to manage staff roles, so that only authorized people can act for the business.
2. As an owner or auction manager, I want to create a draft auction, set terms, buyer charges, deposit requirements, schedule and lots, so that bidders can understand the auction before participating.
3. As an auction manager, I want to assign each lot to a reusable seller record and order lots, so that a multi-seller auction can be prepared and settled.
4. As an auction manager, I want to generate staggered deadlines and adjust individual deadlines or shared-close groups before bidding opens, so that I can review the resulting schedule before publication.
5. As a visitor, I want to browse published auctions, lot descriptions and photos, current bids, deadlines, terms and registration requirements, so that I can decide whether to participate. Drafts remain private.
6. As a bidder, I want to sign in, read and explicitly accept versioned terms, submit registration and any required deposit proof, so that staff can review my eligibility. No proof is requested when no deposit is required.
7. As a bidder, I want to see pending, approved or rejected status, missing requirements and my next action, so that I understand my readiness. Rejections provide a bidder-facing reason without private staff notes; I can correct and resubmit while registration is open.
8. As authorized staff, I want to review registrations and proof, record decisions and set or raise a winning-lot limit, so that eligible bidders can participate with attributable decisions.
9. As a bidder, I want to see my limit and current leading or won count, the current and next required bid, the deadline and my own history, so that I can make an informed bid.
10. As a bidder, I want to confirm and submit a bid, see an understandable decision and safely recover an uncertain result, so that retries do not accidentally create another bid. Accepted bids are binding; ordinary bidder actions can raise but not reduce a proxy maximum or retract a bid.
11. As a bidder, I want to see current leading status, outbid information and deadline extensions, so that I can respond before the effective close. Other bidders' names and contact details remain private.
12. As an auction manager, I want an individual or shared soft-close rule and optional extension cap fixed before bidding, so that the auction closes according to published rules.
13. As an auction manager, I want to postpone an open lot or shared group's deadline with a reason and visible audit, so that an ordinary schedule correction is transparent to bidders.
14. As staff, I want to withdraw an open lot with a recorded reason and effect on winning counts, so that it is not automatically awarded and affected bidders are notified.
15. As a bidder and staff member, I want due lots to reach a reliable sold or passed outcome, so that winners and later financial work reflect the auction result.
16. As finance staff, I want to prepare and review one draft invoice per winning bidder after all auction lots have final outcomes or are withdrawn, so that I can issue an accurate invoice with premium, separately entered taxes and charges, due date, external payment and collection instructions.
17. As a winner, I want to see my issued invoice, payments, balance and any credit or refund, so that I know what remains due. Issuance notifies me by email but does not collect payment.
18. As finance staff, I want to record multiple external buyer payments, deposit applications or returns, corrections and refunds with attributable history, so that balances and credits reflect actual external actions.
19. As finance staff, I want to see overdue invoices and deposits held for bidders without wins, so that I can follow up without automatically changing a sale or moving money.
20. As finance staff, I want to prepare settlements for selected sold lots on fully paid buyer invoices, review commission and adjustments, finalize statements and record external seller payments, so that each seller can be paid and reconciled. A seller may have multiple settlements; a lot cannot occur in more than one finalized settlement except through the specified correction process.
21. As finance staff, I want corrections to preserve original issued or finalized documents, identify changed amounts and reasons, and show follow-up when a buyer payment change affects a finalized settlement, so that history is explainable and money is not silently moved.
22. As authorized staff, I want operational queues, status, relevant audit history, notification failures and restricted financial exports, so that I can act and reconcile work within my role.
23. As provider support, I want limited operational information and opaque references without bidder names or contact details, so that I can investigate without unnecessary private information.
24. As an operator, I want isolated installation resources, observable workers and a tested recovery process, so that failures can be detected and handled without undermining auction outcomes.

## Product rules and acceptance outcomes

### Preparation and eligibility

- Owners and auction managers create, edit and publish drafts. Lots may be added after publication but before bidding starts. After publication, terms, buyer premium and deposit requirement remain fixed; published descriptions and photos can be corrected with a visible, audited change. Ordinary changes after bidding opens cannot change opening bids or increments. Material changes that would make bids unfair need the open exception process.
- Before bidding starts, a published start can be postponed or an auction cancelled with reason and audit; communicate the change and notify registered bidders of cancellation. Earlier starts and cancellation after bidding opens are not ordinary edits.
- Registration may continue during bidding. A configured deadline applies to new submissions and resubmissions; absent one, registration closes when the last open lot reaches its effective deadline. Staff may review timely submissions afterward; approval never reopens a closed lot. An auctioneer may extend the deadline with attribution and visible notice.
- Finance staff, owners and managers can approve or reject registrations and set limits; changes require a reason and audit. An ordinary reduction cannot go below current leading plus won counts. Deposit proof is manually reviewed and remains distinct from a later financial payment or refund.
- Owners alone grant or change staff roles. Owners and finance staff conduct financial actions; managers can view outcomes but need the finance role for those actions. Finance staff can view auction and bid status but cannot create, edit or publish auctions. Support sees role-appropriate operational data, not bidder names or contact details. The full action and field matrix remains open.

### Bidding, schedule and closing

- An auctioneer chooses individual or shared soft close before bidding opens, with trigger window, extension duration and optional cap fixed through bidding. Duration is at least the trigger window. A qualifying bid extends its individual lot or all open lots in its shared group; the cap counts per lot or group respectively. At the cap, valid bids remain possible before the deadline without further extension.
- Shared-close groups can be staggered; extensions can overlap or reorder groups. Lots are assigned before bidding opens. Ordinary changes cannot move groups, shorten a deadline or reopen an expired lot. An owner or manager may postpone an open lot or group with reason, attribution and prompt bidder visibility.
- Bid decisions use current eligibility, permissions, ownership, limit and effective deadline inside the transaction. Decision time is captured after all decision locks and fresh state checks; it also governs extension. A decision before the deadline may commit later; closing must observe it. Explain timing and encourage early bidding.
- A committed request identity, comparison data and original result are retained without expiry. Reauthorize replay; identical retries return the original decision without repeated side effects, and changed payloads conflict. Present that decision separately from current lot state. The detailed lock protocol is under review; the agreed direction serializes auction-changing transactions on the auction row.
- A due lot with a bid becomes sold; one without becomes passed. Closing and retries are idempotent. Withdrawal and its count effects are transactional. Email is outside bid, close and withdrawal transactions; failed delivery cannot undo a business outcome and must be visible for follow-up.
- Live updates are SSE refresh hints and authoritative HTTP snapshots, not authoritative pushed state. If freshness cannot be established, mark information potentially stale and disable bidding until a fresh snapshot and renewed delivery evidence. The reviewed checkpoint protocol, bounds and testing remain open; no periodic client polling or WebSockets are authorized as the target.

### Financial outcomes

- The auction business collects payments externally. Set the auction-level buyer premium before publication and disclose it and the business's descriptions of taxes and charges. Staff enter applicable tax and other charges separately; the application does not determine tax law or rates. An issued invoice shows the due date, payment instructions and collection instructions or link. Email failure does not undo issuance.
- Record actual external payments even if they exceed the balance; show credit separately and do not automatically apply or refund it. Corrections and external refunds are separate entries with reasons and preserve original records. Deposits are never automatically applied or returned. Overdue status does not automatically change the recorded sale.
- Set an agreed seller commission rate before the first settlement, calculate it from the included sold lot prices, and retain the rate used for each finalized settlement. Show described positive or negative adjustments and any applicable tax separately. Provide the seller statement outside the application; sellers have no portal. Later eligible lots can be settled separately.
- Preserve issued invoices and finalized settlements through attributable corrections identifying the original, changed amounts and reason; show revised balance and retain payment history. Corrections move no money. Staff explicitly record additional payments or refunds, and see affected settlements when later buyer-payment changes require follow-up. Detailed reconciliation and correction mechanics remain open.

### Access, operations and acceptance

- Separate installations, credentials and storage; validate trusted hosts without selecting a business by host. Cognito establishes identity; PostgreSQL determines active permissions and bidder ownership. Preserve provider/pool/subject identity, RLS, referential integrity, transaction-local context and narrow worker privileges. Existing tenant controls remain until reviewed replacements are implemented and tested.
- Protect private proof with encrypted installation-scoped storage, validation, restricted short-lived access and required access audit. Do not log sensitive evidence, private links, secrets or tokens. Preserve attributable, tamper-resistant business audit history and apply action-specific field restrictions, including exports and alternate paths.
- Observe bid errors and latency, rejection spikes, workers, database and connection pressure, closing failures and stuck finalizing lots, email backlog and failures, proof uploads and WAF blocks. Recovery targets and detailed procedures remain open. First-client acceptance requires reviewed end-to-end scenarios, evidence and a separate release decision; local verification alone is insufficient.

## Testing decisions proposed for review

Use externally observable behavior at the highest practical existing seam, with direct PostgreSQL function, RLS and privilege seams where transaction and security behavior cannot be demonstrated reliably through the API alone. Existing API, database, worker and browser suites are prior art. Use synthetic data and a disposable PostgreSQL instance, real concurrent transactions and barriers for lock/deadline/revocation schedules, and reused connections for context reset. Test authorized and denied access, audit/redaction, worker privileges, idempotency and retry, bid/close/withdrawal, extensions and both closing modes. Exercise authenticated browser journeys and SSE snapshot races, failure and recovery. Financial tests must cover calculations, ownership, histories, duplicate inclusion and externally recorded payments and corrections once those workflows are specified. Verify representative load, operational failure and recovery separately; marker checks do not prove suites passed. These seams are proposed for owner review, not newly approved by this draft.

## Open decisions and dependencies

- Exceptional auction, lot, bid, terms and schedule interventions, including cancellation after opening and material changes; their effects and notifications.
- Detailed financial correction and reconciliation workflow, calculations, tax and adjustment handling, and exceptional sale/payment cases.
- Complete staff action and field matrix, audit event projections, proof-link lifetime and security review.
- Complete lock graph, revocation ordering, schedule interaction, capacity and near-deadline performance; detailed SSE proof and end-to-end freshness bounds.
- Provider operational recovery targets, procedures, actual acceptance scenarios and evidence. The transition must be completed before financial implementation; schedule design must inform the transaction protocol early.

## Exclusions

The first release excludes automatic payment capture and deposit verification, reserve enforcement, live webcast, floor, hybrid and sealed bidding, buy-now and offers, seller portals, SMS and WhatsApp, accounting and shipping integrations, public third-party API, AI catalogue or assistant features, Redis as auction truth, OpenSearch, ECS/Fargate, Kubernetes and shared multi-client installations. See [scope boundaries](../../AGENTS.md#product-scope-boundaries) for the complete list. No exclusion implies that a future workflow is already designed or authorized.
