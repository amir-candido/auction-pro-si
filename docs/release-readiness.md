# First-release readiness and follow-on context

This is a reference for future feature specification and release review, not an active task list or acceptance. Reassess these historical checks against current specifications and actual evidence. The active feature is [the tenant-free transition](../specs/001-tenant-free-transition/spec.md).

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
| C17 | Capacity | Define realistic concurrent bidders, connections, auction and backup load; run representative tests including close and SSE recovery; approve instance sizing and operating envelope.  |
| C19 | Invoicing, payment collection and seller settlement | Review and verify complete financial workflows, permissions, calculations, corrections, reconciliation, audit and recovery against approved requirements; record remaining exceptions and acceptance. |
| C20 | Staggered scheduling | Review and verify scheduling, visibility and its interaction with both required closing modes, including concurrent bids, extensions, failures and representative load. |

## Paused and later work

- Settlement and invoicing work remains paused and not accepted; slice 25 prompt 17 is the recorded resumption point. On 2026-11-26 the product owner required invoicing, payment collection and seller settlement in the first release. Assess existing work and specify the remaining financial workflows after the tenant-free transition; payment collection method remains open. Authenticated browser actions, terminal-job retention and deployed failure/stale-lease/rollback verification remain open. See [first-release sequencing](Architecture.md#first-release-scope-and-sequencing).
- The former frontend integration proposal remains paused and was not implemented. Slice 20 browser/staff visual checks remain pending; slices 21–23 are otherwise accepted.
- Remediation Sprint 2 is closed. Before scaling beyond the pilot, review close-worker deadlines and shutdown; before scaling proof uploads, review the upload-intent race, which can leave an unusable intent. Before expanding the bidder catalogue, decide whether live auctions belong alongside published auctions.
- After pilot blockers, revisit audit redaction precision, identity-key-fetch failure visibility, email-row latency, request-log cardinality and dashboard dead-state cleanup. Address router duplication, unused packages, unsafe casts, UUID and naming consistency, and logging cleanup when a concrete maintenance trigger justifies it; these are not established pilot blockers.
- **First-release product design — Staggered closing.** The product owner required staggered scheduling in the first release on 2026-11-26. Explore an auctioneer-facing closing-start time and lot interval and their interaction with the required closing modes. Review existing closing modes and rules, bidder-visible schedules, configuration and changes after publication, bid/close concurrency, and operational capacity before specifying or implementing it. Expected commercial benefits remain hypotheses to validate with auctioneers.
- AI panels are disabled previews and do not authorize an assistant. Preserve the user's UI preferences: avoid repeated local-preview notices in staff UI; keep the bidder's subtle focus border without thick outlines, box shadows or decorative outlines.


## Historical operational gap

Staff summary/digest delivery returned SES 403; its cause remains unresolved. Other message acceptance does not establish staff or inbox delivery. An unsent support draft was recorded; external submission requires explicit authorization. Reassess the evidence before creating another fixture.
