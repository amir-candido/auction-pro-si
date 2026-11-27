# Feature Specification: Tenant-free installation transition

**Feature Branch**: `001-tenant-free-transition`  
**Status**: Active; design and review in progress  
**Created**: 2026-11-25

## Outcome

A fresh-buildable, single-client installation removes the tenant model while preserving authorized access, private evidence, auditability and correct auction transactions. Existing tenant protections remain effective until their replacements are reviewed, implemented and tested. The connected auction journey remains paused pending this transition.

## User scenarios and acceptance

1. **Installation operator** can build a clean synthetic installation through the supported migration chain and operate it without choosing a tenant. Verify migrations, seeds, grants, policies and role isolation.
2. **Staff and bidders** can access only operations and resources their active identity and permissions allow. Verify inactive/revoked staff, bidder ownership, proof access, transaction-local context and pooled connections.
3. **Bidders and staff** can rely on correct bids and closing under concurrency, revocation and deadlines. Verify idempotency, winning limits, locking, soft close, audit and narrow worker access with focused transaction tests.

## Observable acceptance cases

- An inactive or revoked staff identity, and an active staff member without the required permission, are denied protected operations. Verify decisions and transaction-local context do not leak across pooled connections.
- A bidder is denied access to another bidder's registration and private proof; authorized access follows the reviewed operation-specific rules and required access audit.
- A new bid whose decision time is at or after the applicable effective deadline is rejected, even if submitted earlier or closing has not been persisted. The owner reaffirmed on 2026-11-27 that decision time is captured after all decision locks and fresh state checks, and that the same time governs any extension. A decision before the deadline may commit later; closing must observe its committed result and extension. Explain the rule and advise bidders to bid early. The exact lock order and implementation remain subject to the open review below.
- An authorized replay of the same idempotency key and payload returns the specified deterministic result without another accepted bid or repeated side effects; reuse with a different amount is rejected. Apply the reviewed replay-authorization rules.
- Present the original bid decision separately from current authoritative lot state. Treat an uncertain outcome as unknown and safely check or retry the same request; do not silently turn an unresolvable old retry into a new bid. Show stale state and disable bidding when current information cannot be verified. The product owner accepted this direction on 2026-11-25. On 2026-11-26 the owner chose permanent retention without expiry of committed request identifiers, comparison data and original results. Tenant-free implementation and verification remain open.
- Bid and close changes retain the required transactional audit and outbox behavior. Verify action-specific fields and redaction against the reviewed projection and canonical specifications.
- Competing bids, closing and relevant staff changes follow the agreed [bid outcomes](../../docs/architecture/bid-transaction.md#10-canonical-transaction-flow), including current eligibility, winning limits, revocation ordering and safe recovery when the bidder's result is unknown.
- The first release supports auctioneer selection before bidding opens of shared or individual soft closing. A qualifying bid extends all open lots governed by the shared deadline in the former mode, and only the bid lot in the latter. The selected rule and applicable deadlines are visible to bidders and staff.

Detailed transaction rules remain in [bid transaction](../../docs/architecture/bid-transaction.md) and [lot closing](../../docs/architecture/lot-closing.md); this list does not replace them.

## Accepted access direction

On 2026-11-25 the product owner accepted the access-model direction for this transition:
individual identities and current permissions govern private operations. Owners manage staff and
oversee auctions and financial review; auction managers run auctions and manage bidder readiness
and proof review; finance staff review readiness, proof and deposits with the auction context
needed for their work; support staff have limited operational and triage access without payment
evidence, deposit amounts or private review notes. Bidders access their own permitted records and
may bid only when eligible. The detailed action and field matrix remains to be completed and reviewed.

Proof remains private, with authorized, audited staff access and short-lived, explicitly configured
access links. After revocation completes, subsequent private requests are denied. A mutation that
has passed its protected authorization decision point may finish before revocation completes; an
already-running read may finish and an issued document link may remain usable until expiry or
separate storage revocation. Background workers receive only the access needed for their jobs.
Application and database boundaries must enforce the applicable restrictions. Existing safeguards
remain until replacements are reviewed, implemented and tested, including denied and direct database
access, worker and pooled-connection cases. Security review and the exact link lifetime remain open.

## Accepted browser-session direction

On 2026-11-25 the product owner approved separate staff and bidder Cognito sign-in with
browser credentials held only in tab memory, initial 15-minute access/ID tokens and an eight-hour
rotating refresh lifetime. Reload or tab closure clears credentials and requires a new sign-in flow.
Current application permissions govern protected requests; Cognito-only revocation can remain
unseen by offline verification until access-token expiry. Sign-out clears the tab and attempts
remote revocation without claiming success if it fails. This is a product decision, not evidence
of implementation or acceptance. See the [session design](../../docs/evidence/2026-11-15-browser-session-design.md)
for interruption handling, verification and remaining deployment and dependency decisions.

## Accepted audit and information-exposure direction

On 2026-11-25 the product owner accepted the following direction. Preserve an attributable history
of consequential actions, including actor, time, relevant resources and, where needed, affected
bidder or registration and before/after state. Business changes and their required audit records
and related effects succeed or fail together. Ordinary application users and workers must not be
able to silently rewrite or delete audit history in operating installations.

All four staff roles may use a role-appropriate audit list. Use explicit, action-specific approved
fields: lifecycle status changes; bid and closing outcomes and amounts only where the role can
read them; coarse registration, proof and deposit outcomes with identifiers limited to authorized
roles and support triage needs; bounded failure categories; and appropriately authorized staff and
support access events. Unknown actions expose only reviewed common identifying fields until their
additional fields are approved. Apply the same boundaries to exports and alternate retrieval paths.
Do not expose proof contents, private links, staff notes, free-text reasons, email contents or other
sensitive details simply because they are attached to an event. Record authorized proof viewing and
review without putting document contents or private links in the audit view or ordinary logs.

An authorized retry of the same bid returns its original result without repeating the bid, extension,
notification or business audit event; a changed request conflicts. Reauthorize before returning the
stored result, and do not reveal or overwrite it when access is denied. Record access grants, changes,
use and revocation as applicable. Security-relevant denials may be recorded separately under a
reviewed policy without disclosing secrets or the private information sought. The exact denial
categories and their audience, event-by-event fields, retention and exceptional correction or deletion
process remain open for review. Security review and tests must cover every role, event type, exports,
alternate paths, nested sensitive data, revocation, retries and unknown events before replacing the
corresponding safeguards.

## Existing development data decision

On 2026-11-25 the product owner confirmed that the project has never been in production and that
existing data need not be retained. This transition targets fresh installations; preserving,
mapping or upgrading old datasets is not a feature requirement. This decision does not itself run
or authorize a particular destructive operation. Future operating installations still require
the separately determined backup, recovery, privacy and audit safeguards.

## Autonomous delivery decision

On 2026-11-26 the product owner authorized autonomous technical review, bounded design decisions, local implementation and verification for this transition. Named reviewer assignment and advance human review are not prerequisites. Record the reasoning, evidence, tests and remaining risks; never represent an agent review as human approval. Preserve existing controls until their replacements are reviewed, implemented and tested. The constitution’s stop conditions, architecture and scope decisions, production and real-data restrictions, and separate release acceptance remain binding. Ask for a concrete human decision only when those conditions apply or the work cannot otherwise proceed.

## Requirements

- **FR-001** Preserve the protections and relationships currently provided by tenant context, keys, policies and grants until tested replacements exist.
- **FR-002** Preserve identity provider/pool/subject uniqueness, installation staff authorization, bidder ownership, proof privacy and narrow worker privileges.
- **FR-003** Preserve transactional bid and close boundaries, idempotency, deadline behavior, winning limits and consequential audit events.
- **FR-004** Append reviewed migrations to the existing checksum-protected history; support a clean synthetic build and revise fixtures and role verification.
- **FR-005** Support a clean installation without requiring preservation or conversion of existing development data.
- **FR-006** Verify source and target effective privileges, function ownership, policies, callers and context, including indirect and worker paths.
- **FR-007** Record decisions, review authorship, evidence and tests; distinguish agent review, human decisions, proposals and verified controls.
- **FR-008** Account for both first-release soft-close modes in the reviewed bid and close protocol and verification; do not treat their product selection as evidence of implementation or acceptance.

## Open decisions and constraints

The product owner agreed to a correctness-first direction: serialize auction-changing transactions using an auction-wide transaction-scoped advisory lock in both closing modes, and measure contention before considering finer-grained concurrency. The detailed lock graph, revocation coordination, deadline protocol, implementation and verification remain outstanding; this direction does not constitute approval of a complete protocol. See the [bid](../../docs/architecture/bid-transaction.md#agreed-auction-lock-direction) and [close](../../docs/architecture/lot-closing.md#close-timing-and-shared-lock-review) contracts.

Extension configuration and intervention rules, detailed action and field permissions, effective intended privilege manifest and security and operations review findings remain open. Source evidence indicates lock-order inversion and `now()` deadline behavior; candidate schedules and the detailed protocol require reproduction and review. The access direction is accepted; replacement controls are not yet implemented or verified. Production, real client data, destructive changes and deployed AWS operations remain subject to constitution safeguards.

## Evidence

- [Transition design and source catalog](../../docs/architecture/database-and-rls.md#source-caller-classification-and-transaction-review-handoff)
- [Historical PostgreSQL lock review](../../docs/evidence/2026-11-25-postgresql-lock-review.md)
- [Historical connected journey evidence](../../docs/evidence/2026-11-20-connected-journey.md)
