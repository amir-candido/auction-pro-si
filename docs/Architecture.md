# AuctionPro Architecture

This overview describes the accepted deployment direction and links the product and technical
contracts. The Express API and database are being rebuilt, with some slices implemented and locally
verified. Some detailed contracts still contain historical examples and must be reconciled before
they are used to implement a feature.

## What AuctionPro is

AuctionPro is software for an auction business to prepare and run timed online auctions. Each
client business has its own provider-operated installation and database; AuctionPro is not a
shared marketplace. Each auction has one seller, and its lots inherit that seller. One seller may
have multiple auctions with different seller-specific settings. Eligible bidders compete to buy
lots using one auction-level closing time shared by all open lots. A qualifying soft-close bid
extends that closing time for all open lots.

Staff may add lots after publication, including after the deadline. Lots added after the deadline
are unavailable for bidding until staff set a future auction deadline; lots already closed remain
closed. Staff may remove lots from the active catalogue while retaining their history. Removing an
open lot with bids follows withdrawal, releases the leader and notifies affected bidders. The
detailed seller, deadline, withdrawal and settlement contracts still need reconciliation; see the
[lot direction](../issues/story-002-prepare-and-publish-an-auction/02-lot-slice-proposal.md).

Staff prepare and publish auctions, review bidder registrations and deposit proof, manage auction
operations, and handle outcomes and financial records. Bidders browse published auctions, register,
accept terms and submit bids. The system must answer a central question at each bid: **Can this
bidder safely and correctly participate in this auction right now?** That answer depends on current
identity, account and registration status, eligibility, winning-lot limits, price and the effective
closing time. Accepted bids and final outcomes must remain consistent under concurrent requests,
retries and worker failures; consequential decisions must be attributable and auditable.

The intended first release also includes invoicing, payment collection, external payment records,
seller settlement and operational recovery. Several of those workflows still need detailed design;
the payment collection method is undecided. See the [product vision](Product_Vision.md) and
[first-release specification](../specs/001-first-release/spec.md) for product scope.

The planned system uses separate staff and bidder web applications, an Express API, PostgreSQL and
background workers. Cognito establishes identity; PostgreSQL determines current permissions and
owns durable auction decisions. Workers carry out operations such as closing lots and sending
notifications, with email outside the business transaction. The API and database are being rebuilt:
protected registration read and auction publication have local implementations and synthetic
verification, while broader auction behavior and deployed readiness remain subject to the reviews
and evidence identified below.

The saved-draft lot-management slice has a staff lots module, authenticated HTTP operations and
transactional PostgreSQL functions. Its [local evidence](evidence/draft-auction-lots/local-verification.md)
covers the synthetic draft journey and the limits of verification. Published lot access, real-browser
and deployed verification remain separate.

## How to use this document

Start with the document map and deployment direction, then use the relevant detailed document
for the question at hand. This document describes requirements and proposed designs. [Release readiness](release-readiness.md) records broader checks. `AGENTS.md` contains the applicable
review and execution constraints.

The detailed specifications still require review and reconciliation. Record conflicts and obtain the
applicable review. SQL, queries and pseudocode illustrate the accompanying rules and require the
same review as other design details.

## Status and precedence

| Material | How to use it |
| --- | --- |
| Agreed deployment direction | The single-instance direction records the user’s agreement to the high-level topology; its detailed design and production use still require review. |
| Detailed database, engine and transaction sections | Reference specifications for their named subjects; historical material is being reconciled for the fresh implementation. Other unresolved differences and detailed decisions require human review. |
| SSE live-update direction | SSE hints, HTTP snapshots and ordered delivery checkpoints are agreed directions. On lost freshness, show stale information and disable bidding until recovered; two-second checkpoints, two-second commit-to-display and eight-second expiry are initial test targets. The detailed protocol, final bounds, implementation and verification require review. |
| SQL, queries, pseudocode and examples | Illustrations of the accompanying design, subject to correctness, implementation and deployment review. |
| Feature artifacts and linked evidence | Source for active task order and observed verification; release readiness is recorded separately. |

The document map identifies the reference section for each subject. The agreed deployment direction
supersedes the former ADR-001 topology only as described in that direction; other safeguards remain.
`AGENTS.md` supplies the project’s execution and review constraints. When requirements or detailed
sections conflict, preserve the conflict, obtain the applicable human review and record the decision
before changing the affected behavior.

## Contents and document map

| Document | Scope and status |
| --- | --- |
| [Deployment and operations](architecture/deployment-and-operations.md) | Agreed single-installation direction; detailed infrastructure, security and operations require review. |
| [Frontend and API](architecture/frontend-and-api.md) | Application organization and publication; local verification and deployed gates are identified in each section. |
| [Identity and proof](architecture/identity-and-proof.md) | Identity, protected registration access and private proof. |
| [Database](architecture/database.md) | Approved database design, authorization contract, and transaction and privilege review; remaining reviews are identified in place. |
| [Bidding and closing](architecture/bidding-and-closing.md) | Auction rules, bid and close contracts, replay and closing worker; detailed transaction protocol remains under review. |
| [Scheduling](architecture/scheduling.md) | Historical staggered and individual schedules and soft-close details; reconcile with the agreed auction-level closing direction and bid and close contracts before implementation. |
| [Live updates](architecture/live-updates.md) | SSE and freshness direction; protocol and verification remain open. |
| [Finance](architecture/finance.md) | Invoice, payment record and settlement directions; detailed workflows and verification remain open. |
| [Notifications](architecture/notifications.md) | Email and notification delivery direction and follow-ups. |
| [Decisions](architecture/decisions.md) | Recorded product and architecture decisions. |

The map identifies the reference document for each subject. Applicable reviews remain required;
acceptance of a direction does not establish implementation, verification or release readiness.

## Reading the bid and close contracts

Start with the [bid transaction flow](architecture/bidding-and-closing.md#bid-transaction-contract) for the bid decision and
the [close-worker operating model](architecture/bidding-and-closing.md#lot-closing-contract) for closing. These are the current
contract locations for their respective boundaries. The [engine rules](architecture/bidding-and-closing.md#auction-rules-contract)
describe product behavior; the [database design](architecture/database.md#database-and-authorization-contract)
describes proposed data and isolation boundaries. Related sections must be reconciled with those
contracts rather than treated as independent approval of a conflicting recipe.

Use these distinctions at the point where a rule or example appears:

- **Agreed decision:** only the specifically identified product rule or operating decision is
  agreed. Its detailed design, implementation and verification can still be open.
- **Proposed detail:** a candidate design requiring the applicable review before implementation;
  approval remains open.
- **Unresolved question:** a decision or conflict that requires review. Do not fill the gap by
  assuming an example or existing code is correct.
- **Historical example:** retained context with its specific conflict and replacement or open
  question identified; use it for context during review.

Known incorrect recipes must be removed from the active specification or explicitly identified as
historical at their point of use. A retained example must state its particular limitation; a general
disclaimer alone is insufficient. Where a safe replacement depends on an unresolved design, describe
the contract and link the review question rather than inventing executable SQL. Reconciliation is in
progress, so older examples elsewhere may not yet follow these conventions.

Feature artifacts and evidence distinguish implementation and verification from release acceptance.

## Known unresolved specification questions

- **Bid decision time implementation:** The user agreed to the decision-time rule in the bid
  transaction section. PostgreSQL `now()` is transaction-start time and cannot implement that
  rule. Locking, applicable deadlines, implementation and verification still require review.
- **Close-worker implementation details:** The agreed [closing contract](architecture/bidding-and-closing.md#lot-closing-contract) describes the operating model. Its narrow
  selection interface and permissions, end-to-end lock order, deadline handling and implementation
  details still require review and verification. The former batch recipes did not establish
  separate commits and have been removed.
- **Live-update freshness:** An open SSE connection or heartbeat does not prove event delivery.
  The agreed checkpoint direction needs a reviewed protocol, bounded delivery and verification.
- **Idempotent bid responses:** The product owner approved separately presenting the original bid
  decision and a current authoritative snapshot, treating uncertain outcomes as unknown and safely
  retrying the same request. Permanent retention of committed request identities and results is agreed. The [recorded decisions](architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30) specify initial response fields and concurrent retry behavior; their detailed protocol and implementation require review.
- **Auction status and soft close implementation:** The shared auction-level closing direction is
  agreed; reconcile historical individual and staggered deadline designs, concurrent state changes,
  extension configuration and implementation with it before use.
- **Registration state:** The former bid skeleton used registration state read before locking to
  evaluate limits. It was removed; the current limit and count must be read under the reviewed
  locking protocol.
- **System errors:** A rolled-back transaction cannot retain its own `SYSTEM_ERROR` attempt.
  Report failures separately, without claiming an unknown outcome failed or recording a false
  business rejection; the operational reporting and any separate persistence path require review.
- **Operational examples:** Older worker reporting references must be reconciled with the agreed
  host-based deployment direction and its unresolved monitoring design.

This list records known questions; a complete audit and applicable approvals remain open.


## Previous section locations

Older links to sections of this overview continue to land here; follow the corresponding document link.

<a id="frontend"></a><a id="staff-application-architecture"></a><a id="bidder-application-architecture"></a><a id="bidder-frontend-delivery"></a><a id="api"></a><a id="code-architecture"></a><a id="shape-and-responsibilities"></a><a id="modules-and-code-placement"></a><a id="implemented-api-structure"></a><a id="verification"></a><a id="database-capability-navigation"></a><a id="publication-http-contract-direction"></a><a id="publication-as-a-blueprint"></a><a id="auction-publication"></a>
[Frontend And Api](architecture/frontend-and-api.md)

<a id="identity-and-authorization"></a><a id="identity-boundary-and-protected-registration-read"></a><a id="private-deposit-proof"></a>
[Identity And Proof](architecture/identity-and-proof.md)

<a id="database"></a><a id="auctionpro-first-release-database-design"></a><a id="recommendations"></a><a id="records-and-enforcement"></a><a id="from-publication-to-a-recorded-sale"></a><a id="financial-documents-and-entries"></a><a id="delivery-and-live-reads"></a><a id="auction-state-and-sse"></a><a id="transaction-and-lock-order"></a><a id="implicit-waits-to-verify-in-the-writer-reviews"></a><a id="bid-idempotency-key-table-and-replay"></a><a id="recovery-and-reconciliation"></a><a id="first-physical-slice--protected-registration-read"></a><a id="candidate-tables-and-keys"></a><a id="database-interface"></a><a id="request-and-transaction"></a><a id="required-evidence-for-the-slice"></a><a id="review-gates-and-pending-decisions"></a><a id="database-and-authorization-contract"></a><a id="transaction-schema-locks-and-privileges"></a><a id="candidate-lock-order-and-writer-inventory"></a><a id="identity-and-effective-authority"></a><a id="review-and-verification-requirements"></a>
[Database](architecture/database.md)

<a id="bidding-and-closing"></a><a id="bid-transaction-contract"></a><a id="proposed-transaction-map-for-review"></a><a id="review-findings---2026-11-30"></a><a id="proposed-field-ownership"></a><a id="auction-rules-contract"></a><a id="bid-decision-replay"></a><a id="lot-closing-contract"></a><a id="workers"></a><a id="closing-worker-selection-and-retry"></a><a id="review-and-verification-still-needed"></a>
[Bidding And Closing](architecture/bidding-and-closing.md)

<a id="invoicing-and-external-payment-records"></a><a id="seller-settlement"></a>
[Finance](architecture/finance.md)

<a id="staggered-schedules-and-soft-close"></a>
[Scheduling](architecture/scheduling.md)

<a id="email-and-notification-delivery"></a><a id="manual-ses-failure-follow-up"></a>
[Notifications](architecture/notifications.md)

<a id="live-updates"></a><a id="sse-live-update-design"></a><a id="accepted-product-direction--2026-11-25"></a><a id="reviewable-implementation-proposal"></a><a id="agreed-checkpoint-direction"></a><a id="bidding-freshness"></a>
[Live Updates](architecture/live-updates.md)

<a id="operations"></a><a id="recovery-and-first-client-acceptance"></a><a id="architecture-single-instance-client-deployment-direction"></a><a id="decision-and-historical-context"></a><a id="product-and-ownership"></a><a id="production-account-and-client-resource-isolation"></a><a id="domains-network-and-deployment-security-direction"></a><a id="proposed-application-boundaries"></a><a id="deployment-topology"></a><a id="correctness-and-worker-operation"></a><a id="first-release-scope-and-sequencing"></a><a id="recovery-and-operations"></a><a id="capacity"></a><a id="release-gates"></a><a id="decisions-still-needed"></a><a id="implementation-planning"></a>
[Deployment And Operations](architecture/deployment-and-operations.md)

<a id="product-and-architecture-decisions"></a><a id="auction-editing---2026-12-07"></a><a id="staff-and-bidder-access---2026-12-07"></a><a id="first-release-database-design---2026-12-06"></a><a id="registration-identity---2026-12-06"></a><a id="bid-replay-access---2026-12-03"></a><a id="cost-review---2026-12-02"></a><a id="integration-hostnames---2026-12-02"></a><a id="infrastructure-as-code---2026-11-30"></a><a id="frontend-tracer-hosting---2026-11-30"></a><a id="auction-row-locking-direction---2026-11-30"></a><a id="architecture-critique-interview-decisions---2026-11-30"></a><a id="bid-and-close-behavior"></a><a id="recovery-security-and-operations"></a><a id="live-updates-1"></a><a id="currency-and-finance"></a><a id="first-client-acceptance-and-sellers"></a><a id="soft-close-configuration"></a><a id="staggered-scheduling-and-shared-closing"></a><a id="invoicing-and-payment-records"></a><a id="seller-settlement-1"></a><a id="financial-exports"></a><a id="staff-access"></a><a id="bidder-eligibility"></a><a id="bidding-and-outcomes"></a><a id="access-sessions-and-audit"></a>
[Decisions](architecture/decisions.md)
