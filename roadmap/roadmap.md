# AuctionPro roadmap

This is the single ordered plan for project milestones and tasks. It records what has been done, what remains and the next task. Supporting evidence and release criteria are linked where useful; product and transaction specifications remain authoritative. A completed task does not mean a capability is accepted for release.

## Current work

**Milestone:** Connect and verify the auction journey.

**Current product task:** Finish staff auction and lot preparation (partly complete).

**Mode:** Build.

**Outcome and limits:** Complete safe staff auction and lot preparation through bounded, reviewed increments. The approved lot-creation policy and publication audit hardening are implemented server-side; do not expose actions or change other authorization, schema, lifecycle, RLS or database roles without human review. The bidder refresh task remains partly complete, with broader visual review deferred.

**Checks:** Verify authorization, lifecycle races, audit and rollback through the actual connected paths; complete the deferred staff browser checks. Obtain human review before additional high-risk implementation.

**Individual lot creation connected, browser verification pending:** Following approval to expose this bounded action, the authenticated draft-auction lot list offers individual creation through the existing endpoint. The form uses UTC close times, prevents duplicate submission, refreshes the list after success or an uncertain response, and directs staff to check the list before retrying an uncertain outcome. Focused client contract tests, staff typecheck and build passed; the build retains its large-chunk warning. Browser creation, reload, audit matching, double-submit and failure/recovery checks remain outstanding. Bulk import and publication controls remain unconnected in this increment; existing server authorization and audit were not changed.

**Publication preparation and audit hardening:** The user approved requiring complete settlement configuration as part of auction preparation without enabling invoicing. The database publication function checks active owner/manager identity, locks auction then configuration, checks draft status, readiness and expected revision, freezes configuration and publishes. Migration 072 makes the function write both freeze and publication audit events and rejects absent or incorrect actor type; the API no longer duplicates the publication event. On a fresh disposable PostgreSQL 16 cluster, role setup, migrations, role verification and seed passed, as did focused publication DB tests, lifecycle unit tests and eight staff-lot/API tests. These cover direct function audit, rollback of state and audit, stale revision, missing actor type, one publication audit through the HTTP route and lot/publication contention. The database was removed. Non-draft and missing auction/configuration map to 404; revision, frozen and incomplete conflicts map to a generic 409. Actionable conflict UX, fuller route authorization and failure checks, uncertain outcomes and browser review remain open. No connected publication control was added; settlement and invoicing remain paused.

**Lot creation policy implemented, focused checks passed:** The user approved owner/manager-only creation in draft auctions for individual and bulk paths and the narrow locking function. Migration 071 adds a no-login-owned SECURITY DEFINER function that checks transaction-local staff context and membership and locks the tenant auction; PUBLIC execution is revoked and no auction UPDATE grant is added to the app. Both paths use it inside their transactions. On fresh disposable PostgreSQL 16 clusters, role setup, all migrations, role verification, seed and seven focused staff-lot tests passed. Tests cover allowed and denied roles, individual and bulk creation, non-draft and cross-tenant denial, missing context, function privileges, lot/audit rollback, and lock contention with the actual publication function in both orders. A service-level injected failure after the first bulk lot rolled back all lots and audit events; HTTP/process failure injection was not performed. The task-created test clusters were removed. Broader browser checks and production review remain open. No creation UI was exposed. Publication and frozen settlement configuration require separate review.

**Bidder refresh progress:** Explicit lot refresh, failure warning and retry are implemented; the 15-second network timer was removed. Bidder build and focused refresh tests passed. On 2026-11-20, fresh disposable PostgreSQL 16 containers passed role setup, migrations, role verification, seed and synthetic fixture creation. The API and both bidder modes ran on loopback. The user reported that the original API-mode description remained until refresh, the updated description appeared after refresh, the stale warning appeared offline and cleared on recovery. Sample-mode refresh had no visible effect while offline; it uses local sample data and offers no lasting success feedback. The browser access host was unavailable to the agent. The task-created API, web servers and containers were stopped; existing containers were untouched. A broader visual review remains open. Sample-mode offline behavior is not evidence of API failure handling.

A bidder viewing a lot can explicitly refresh its public snapshot and see when a refresh fails or displayed information is stale or unavailable. Replace the newer lot page's 15-second network refresh; do not add polling or WebSockets. Countdown display is not bid authority. Keep demo and API behavior distinct; do not enable real registration or bidding or change identity, API routes, auction rules, database, infrastructure or SSE. An old snapshot must not suggest that a bid is authorized.

**Bidder refresh remaining checks:** Complete the broader visual review locally using synthetic data; sample mode uses local data and cannot demonstrate network failure. Preserve the deferred staff checks below. Supporting reads: [bidder instructions](../apps/bidder-web/README.md) and [local synthetic setup](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md). The local bypass and host override do not verify Cognito or production host trust. The bidder proxy currently covers `/public` and `/bidder`, not authenticated `/auctions` paths; review any needed configuration separately.

**Current limits:** Deployed AWS commands are user-operated by default; real client data and production deployment are not authorized. Preserve existing uncommitted changes. Do not create fixtures on shared development environments with workers active.

Local development guide (Improve): consolidated commands and explanations for disposable PostgreSQL, the API and both web apps in [local development](../docs/local-development.md). This documentation pass did not verify a new setup; a subsequent narrow refresh fixture is prepared as noted above, and bidder refresh visual review remains deferred.

Architecture document split (Improve): deployment overview and subject specifications now have separate linked files. Decisions and open reviews remain as recorded; bidder refresh visual review remains deferred.

Documentation consolidation and consistency sweep: the product vision and [architecture](../docs/Architecture.md) now distinguish target behavior, deferred exports and roadmap sequencing. Detailed auction specifications have not been newly reviewed or accepted; live-update design and browser checks remain open.

Documentation critique (Understand): reviewed the vision and architecture for clarity and risks; bid timing and specification reconciliation need review. No implementation or release acceptance is implied. Bidder refresh visual review remains deferred.

Architecture reconciliation (Improve): aligned the document with recorded worker, bid-response and
live-update directions, and marked transaction timing and conflicting examples for review. This is
a documentation revision, not implementation or acceptance; bidder refresh browser checks remain open.

Bid decision-time agreement (Understand): the user approved the decision-time rule in
[architecture](../docs/architecture/bid-transaction.md#10-canonical-transaction-flow). A bid waiting past its
applicable deadline is late; a pre-deadline decision may commit later, and soft-close eligibility
uses the same decision time. Implementation, lock and deadline review, tests and acceptance remain
open. Bidder refresh visual review remains deferred.

Documentation status clarification (Improve): added a status and precedence guide and recorded known unresolved specification questions in [architecture](../docs/Architecture.md#status-and-precedence). This is a reading guide, not approval or reconciliation of the detailed designs; the listed reviews and bidder refresh browser checks remain open.

Architecture reconciliation (Improve, documentation pass done): all 18 planned tasks established the baseline and inventory, consolidated the [bid contract](../docs/architecture/bid-transaction.md#10-canonical-transaction-flow) and [close-worker contract](../docs/architecture/lot-closing.md#6-worker-architecture), removed conflicting timing and batch skeletons, and specified future review and verification. Documentation status, diff whitespace and local Markdown links were checked. Baseline: commit `a8e42c0b75776040ea8962c9880564d2cc4f8e99`, architecture blob `b416d5495e57d24542e6ba33064a5828cb034c73`.

Human review remains outstanding for the shared lock order and fresh reads, applicable deadlines and lifecycle races, worker interfaces and permissions, tenant context, audit and failure reporting, and authorization and schema implications. Idempotency retention, expiry and late replay, response naming, soft-close edge cases, monitoring thresholds and recovery also remain open. Reviewers and owners are unassigned; documentation changes do not prove implementation, application test success, deployment or release acceptance. Bidder refresh visual review remains deferred.

Close-worker operating model (Understand, agreed): the user agreed to the [one-lot transaction and bounded-run contract](../docs/architecture/lot-closing.md#6-worker-architecture), including per-run exclusion, progress past failures, safe retries, coordinated bid and staff changes, shutdown and visible backlog. The decision is recorded; it does not establish implementation or release acceptance. Review the narrow selection interface and permissions, shared lock order, applicable deadlines and shutdown details before implementation. Verify independent commits, fairness under backlog, retries, concurrent workers and bids, staff changes, audit, outbox and monitoring. No deployed verification is authorized. Bidder refresh visual review remains deferred.

Auction lifecycle and soft-close decision (Understand, agreed): an eligible lot accepts bids only before its own effective deadline while the auction is `open` or `closing`; `closing` starts after the first lot closes if others remain, and `closed` follows final outcomes for all active lots. Calculate a qualifying extension from the accepted bid decision time. See [auction rules](../docs/architecture/auction-rules.md#7-auction-open-rules) and [soft close](../docs/architecture/auction-rules.md#17-soft-close-rules). Review deadline-preserving configuration, concurrent status transitions and finalization; update implementation and verify boundary, extension, lifecycle, UI and concurrency behavior. This records product decisions, not implementation or release acceptance. Bidder refresh visual review remains deferred.

Live-update delivery direction (Understand, agreed): use SSE to deliver complete, versioned public lot bidding snapshots in the normal case, with HTTP snapshots for initial load and recovery or reconciliation. This supersedes the earlier refresh-hint-only direction; update the detailed architecture and project instructions through review before implementation. The snapshot must reflect a coherent committed state; private bidder-specific information needs separately authorized delivery. Preserve the checkpoint direction below. Design, security review, implementation and verification remain open; bidder refresh visual review remains deferred.

Live-update checkpoint direction (Understand, agreed): record committed changes atomically and use ordered checkpoints on the same delivery path to support a bounded “Live” claim. The [protocol](../docs/architecture/live-updates.md#agreed-checkpoint-direction), security and operating model require review, implementation and verification; no timing target or release acceptance is established. Bidder refresh visual review remains deferred.

## Status guide

Documentation consolidation: the agreed deployment direction is in the architecture document. The newer live-update delivery direction above supersedes its refresh-hint-only description pending architecture review; detailed design, implementation, reviews and release checks below remain open.

- **Done:** the stated task was completed with the evidence linked; this is not release acceptance.
- **Partly complete:** some work exists, with named checks or behavior outstanding.
- **Blocked:** an identified decision or dependency prevents completion.
- **Planned:** work remains to be scoped or started.

## Milestone 1 — Establish and understand the foundations

**Outcome:** A synthetic local environment exists and the main identity and data boundaries have been reviewed. This does not establish production readiness.

1. **Done — Establish and triage a local baseline.** A disposable database passed role setup, migrations, role verification, seed and 143 database tests. Initial API run had one database-name-dependent failure; a later full API rerun passed 195 tests in a fresh database named `auctionpro`. Builds passed. [Baseline](../docs/evidence/2026-11-15-local-baseline.md), [rerun](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md).
2. **Done — Review identity and isolation principles.** The user accepted the review proposals; detailed production session, origin and stream credential decisions remain open. [Review](../docs/evidence/2026-11-15-identity-isolation-review.md), [session design](../docs/evidence/2026-11-15-browser-session-design.md).
3. **Done — Plan the first integrated journey.** The synthetic journey was planned, not accepted or demonstrated end to end. A synthetic staff-to-bidder-to-close demonstration remains planned; it does not replace separate private proof testing.
4. **Done — Connect local synthetic identity.** Staff and bidder local browser paths were verified using test authentication, not Cognito or production sessions. [Evidence](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md).
5. **Done — Review and enforce draft-auction roles.** The approved role policy passed focused local authorization, persistence and audit tests. [Evidence](../docs/evidence/2026-11-15-draft-auction-authorization.md).

## Milestone 2 — Connect and verify the auction journey

**Outcome:** Staff can prepare an auction and a bidder can safely participate in a synthetic auction, with results and important failures visible. Individual tasks do not accept the whole journey.

1. **Partly complete — Create a draft auction.** The UTC form exists and focused API checks passed. After the screens are connected, verify browser creation and reload, matching saved configuration and audit, and loading/double-submit interactions. UTC-only is an intentional initial limitation.
2. **Done — Inventory and sequence the connected screens.** The prototype uses sample state; the authenticated staff app and bidder API mode must be checked as actual wired applications.
3. **Partly complete — Connect the staff auction list and detail.** Focused staff checks, typecheck and build passed; browser, responsive, visual and tenant-switch checks remain. Tests covered selected-tenant contracts, cancelled requests and denied/unavailable responses; the build retained a large-chunk warning.
4. **Done — Review staff lot preparation.** Creation and lifecycle actions need further review. [Review](../docs/evidence/2026-11-16-staff-lot-preparation-review.md).
5. **Partly complete — Connect the read-only staff lot list.** Focused staff checks, typecheck and build passed; browser, interaction, tenant-switch and failure/recovery checks remain. Creation, import, editing and lifecycle actions are not exposed. Tests covered path encoding, credentials, empty, cancelled, denied and unavailable responses; the build retained a large-chunk warning.
6. **Partly complete — Make bidder lot refresh safe.** Implementation, build and focused tests passed; user-reported API refresh, offline warning and recovery passed. Remaining browser checks and sample-mode feedback are described in Current work.
7. **Planned — Finish staff auction and lot preparation.** Review roles, state changes, persistence and audit before exposing actions; complete the deferred browser checks. Auction publication depends on frozen settlement configuration and revision; review its readiness and scope without bypassing it.
8. **Planned — Connect bidder catalogue, registration and terms.** Distinguish demo state from durable actions and verify access and persistence.
9. **Planned — Connect readiness and private proof review.** Verify terms, approval, deposit and restrictions; review private document access separately.
10. **Planned — Correct bid decision timing.** Review the bid and close-worker lock order, transaction boundaries and retry behavior before changing this auction-critical path. Capture one actual database wall-clock time after the required locks; compare it with the applicable current deadline under the reviewed locking protocol, rejecting at or after the deadline, and use that same time for soft-close eligibility. A bid decided before close may commit after it; one waiting past close is rejected. Update the transaction specification and implementation together. Verify lock contention across the deadline, the exact boundary, delayed commit, extensions calculated from bid decision time, deadline-preserving configuration, soft-close windows and limits, rejected bids, and concurrent bids and closing, including failure and retry behavior. Human review remains required; implementation and acceptance are not implied.
11. **Planned — Connect and verify bidding.** Demonstrate accepted and rejected bids, retries, concurrent bids, limits and audit against the authoritative database. A replayed bid result confirms the original decision; any amounts in it describe that decision, not necessarily the current lot. Fetch and display a separate authoritative lot snapshot for the current bid, leading status and next required amount. If freshness cannot be established, show that the position may be out of date, offer retry and disable bidding until freshness is restored. Reconcile the transaction specification and response naming with this distinction; test a retry after another bidder changes the lot and snapshot failure/recovery.
12. **Planned — Show closing and outcomes.** Implement and verify the agreed [close-worker operating model](../docs/architecture/lot-closing.md#6-worker-architecture) after the outstanding technical review. Verify bids on eligible lots during closing, first and last lot status transitions, late rejection before worker completion, finalizing, sold/passed outcomes, retries and audit. The product close cadence is one minute; a manual local worker run does not prove scheduled operation. Verify the UI and database refer to the same records, with matching audit and outbox evidence.
13. **Planned — Review and implement live updates.** The user selected SSE delivery of complete, versioned public lot bidding snapshots, with HTTP snapshots for initial load and recovery or reconciliation, without periodic client polling or WebSockets; scheduled server workers remain necessary. Review and reconcile the earlier refresh-hint-only architecture and project instructions before implementation. Define the public snapshot fields and coherent committed-state boundary; keep private bidder-specific state separately authorized, including changes caused by other lots. Evaluate snapshot fan-out and load. Design, security review, failure recovery and browser verification remain open. Existing legacy mechanisms and LIVE-1 remain: the worker emits `event_type` while client validators expect `type`; actual impact depends on wiring. Check the committed-event-to-client contract and actual browser wiring during replacement; repair the legacy path only if migration requires it. See [SSE design](../docs/architecture/live-updates.md#architecture-sse-live-update-design-for-review).

   Review and specify the agreed [checkpoint direction](../docs/architecture/live-updates.md#agreed-checkpoint-direction), including commit ordering, duplicate and out-of-order handling, subscription handoff, same-path delivery, gap detection, replay or HTTP snapshot recovery, snapshot reconciliation, buffering, expiry and an end-to-end freshness bound. Evaluate commit-ordered PostgreSQL change streams and operational tradeoffs; timing examples are not approved targets. Verify failures, recovery, browser wiring, isolation and operator alerts within the agreed bound. This direction is not implementation or acceptance.

The staff prototype and authenticated app remain separate except for connected screens; the newer bidder UI is primarily demo state. Do not claim browser or live-update acceptance where it has not been demonstrated.

## Milestone 3 — Prove operation and recovery

**Outcome:** With separate authorization, a synthetic installation is exercised through operational failures and recovery.

1. **Planned — Review production identity, origin, client isolation and security.** Local synthetic authentication is not evidence of production Cognito or session security.
2. **Planned — Review and verify scheduled workers, email, monitoring, backup/restore, upgrades and capacity.** Preserve narrow worker access and visible failures. Database migration review is a production sign-off gate.
3. **Blocked — Resolve staff summary/digest delivery.** SES returned 403; the cause remains unresolved. Other message acceptance does not prove staff or inbox delivery. An unsent support draft exists; external submission requires explicit authorization. Do not create another fixture without new evidence.
4. **Planned — Resolve operating decisions.** Decide account, region, client resource isolation, recovery targets, cost, support and incident ownership. Prior targets are proposals, not approvals.

## Milestone 4 — First-client release

**Outcome:** An authorized reviewer accepts the required evidence and operating arrangements before real client data or auctions are used.

1. **Planned — Complete release evidence and review.** Use the first-release acceptance checks below; all capabilities await release acceptance. Include tenant isolation, correct bidding and closing, private proof, audit, operations, recovery and capacity.
2. **Planned — Approve onboarding and go/no-go.** Production infrastructure, deployment and client-data use need separate review and authorization.

## First-release acceptance checks

All capabilities below await release acceptance. For each acceptance, record the environment and version, date, commands and results (including failures and skipped checks), evidence link, reviewer and unresolved exceptions. Browser evidence must use the actual connected application; deployment evidence must name the environment. Define capacity and recovery targets before judging tests. Owners and reviewers remain unassigned until explicitly recorded. Review any additional legally or contractually required capability before release.

| ID | Capability | Acceptance evidence |
| --- | --- | --- |
| C01 | Repeatable local installation | Fresh checkout with synthetic data: documented dependency install, PostgreSQL setup, migrations, separate roles, builds and applicable tests; results and prerequisites reproducible.  |
| C02 | Isolation and authorization | Tests show absent or wrong tenant context, cross-tenant and cross-user access, revoked membership and insufficient role fail safely; pooled SET LOCAL context resets; runtime roles remain separate from table owners and subject to RLS.  |
| C03 | Schema and migration safety | Full ordered migrations apply cleanly; checksums, grants, RLS, functions and upgrade path reviewed and tested; migration review and production sign-off findings resolved.  |
| C04 | Identity and sessions | Staff and bidder use separately reviewed identity flows; browser tests cover callback and state, expiry, sign-out, revoked access and safe handling of credentials and errors.  |
| C05 | Auction and lot preparation | Authorized staff create, edit and publish the first-release auction and lots; invalid actions and unauthorized access fail; changes and relevant audit events persist.  |
| C06 | Catalogue and registration | Bidder reaches the correct client catalogue, authenticates, registers and accepts terms; registrations are private and durable; duplicate and unauthorized requests behave safely.  |
| C07 | Proof and readiness | Bidder submits permitted proof privately; authorized staff review it; readiness reflects terms, approval, deposit and restrictions. Access, audit and failure tests confirm payment evidence stays private.  |
| C08 | Correct bidding | Actual bidder journey proves accepted and rejected bids, idempotency including different amounts, concurrency, limits, eligibility and audit against authoritative database state.  |
| C09 | Closing and outcomes | At effective close, late bids fail even if the worker is delayed; finalizing is visible; sold/passed outcomes persist once, with soft-close and retry/concurrency tests and traceable audit.  |
| C10 | Live state and recovery | Authorized SSE delivers coherent, versioned public lot snapshots; initial and recovery HTTP snapshots, reviewed, expiring end-to-end delivery evidence and reconciliation support any “Live” claim. Verify initial-read races, lost, duplicate and out-of-order events, private-state authorization, a stalled dispatcher with an open socket, delayed snapshots, reconnect, suspended tabs, expiry, rollback, restart and slow clients cause safe recovery or visible stale state within the agreed bound; bidding stays disabled while freshness is uncertain. Verify browser wiring, isolation, bounded queues, operator alerts and representative load; periodic client polling is excluded.  |
| C11 | Close and email workers | Reviewed non-Lambda adapters use narrow roles, expected close cadence, bounded work, overlap protection, retries and safe shutdown. Inject failure and restart; verify finalizing and backlog visibility and unchanged committed outcomes.  |
| C12 | Notification delivery | Synthetic end-to-end SES delivery and failure/retry evidence for required release notifications; staff can see and act on failures. Distinguish provider acceptance from inbox delivery.  |
| C13 | Staff oversight and audit | Staff inspect readiness, lot status, important decisions, outcomes and operational exceptions with role-appropriate access; consequential actions have traceable, safe audit records.  |
| C14 | Client deployment and security | Reviewed installation demonstrates host/TLS and domain trust, private database and proof access, least-privilege roles and credentials, client resource isolation, secure administration and tested authentication boundaries.  |
| C15 | Backup, restore and upgrades | PostgreSQL-aware backup and WAL chain restored on replacement infrastructure within approved targets; roles, RLS, audit, bid/close and outbox reconciliation checked. Rehearse upgrade and rollback or forward-fix.  |
| C16 | Operational visibility and response | Alerts for application, workers, database, finalizing lots, outbox, storage, backups/WAL and certificates reach a named operator; exercise failure, incident and auction-suspension procedures.  |
| C17 | Capacity and cost | Define realistic concurrent bidders, connections, auction and backup load; run representative tests including close and SSE recovery; approve instance sizing, monthly cost and operating envelope.  |
| C18 | First-client governance | Approve production account, client onboarding, provider access, privacy, support, data retention/offboarding, recovery targets, incident ownership and go/no-go evidence before real client data.  |

## Paused and later work

- Settlement and invoicing are paused and not accepted; slice 25 prompt 17 is the recorded resumption point. First-release inclusion requires an explicit scope decision. Authenticated browser actions, terminal-job retention and deployed failure/stale-lease/rollback verification remain open.
- The former frontend integration proposal remains paused and was not implemented. Slice 20 browser/staff visual checks remain pending; slices 21–23 are otherwise accepted.
- Remediation Sprint 2 is closed. Before scaling beyond the pilot, review close-worker deadlines and shutdown; before scaling proof uploads, review the upload-intent race, which can leave an unusable intent. Before expanding the bidder catalogue, decide whether live auctions belong alongside published auctions.
- After pilot blockers, revisit audit redaction precision, identity-key-fetch failure visibility, email-row latency, request-log cardinality and dashboard dead-state cleanup. Address router duplication, unused packages, unsafe casts, UUID and naming consistency, and logging cleanup when a concrete maintenance trigger justifies it; these are not established pilot blockers.
- **Planned product design — Staggered closing with individual soft close.** Explore an auctioneer-facing closing-start time and lot interval, with late qualifying bids extending only the affected lot. Review existing closing modes and rules, bidder-visible schedules, configuration and changes after publication, bid/close concurrency, and operational capacity before specifying or implementing it. Expected commercial benefits remain hypotheses to validate with auctioneers.
- AI panels are disabled previews and do not authorize an assistant. Preserve the user's UI preferences: avoid repeated local-preview notices in staff UI; keep the bidder's subtle focus border without thick outlines, box shadows or decorative outlines.

## Working on this roadmap

Keep milestones in order and completed tasks visible. Give the current task a mode, outcome, boundaries and checks; detail later tasks when they are ready. Update the roadmap after a completed task only if that task involved changes to files; tasks with no file changes do not require a roadmap update. Update status based on observed evidence, not assumptions. Link durable evidence or decisions rather than copying logs into this file. Record a blocker or unfinished check explicitly; do not call it passed. Applicable human reviews and deployed-AWS rules in AGENTS.md remain in force.
