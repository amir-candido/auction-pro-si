# Restart: open work and prior observations

The API and database are being rebuilt. Prior observations below describe the removed implementation;
they are design and regression inputs, not claims about the new system. No new implementation or fix
has been verified. Historical details remain in Git history.

## Auction correctness and access

- A bid was accepted after waiting past the deadline on a lot or proxy row. Decide using fresh state and
  time after the decision locks; test both waits with concurrent transactions.
- A bid was accepted after a suspension committed while it waited. Define and test revocation ordering.
- Batch and direct closing deadlocked. Define a shared lock order and test concurrent close paths.
- A close used stale time after waiting for a bid when soft close was disabled. Test fresh deadline and
  winner decisions, including extensions and bid-versus-close races.
- A synthetic staff authorization model permitted suspension after its modeled authorization point;
  it did not exercise a business mutation. Test revocation against actual protected mutations.
- A bid function chain used a migration role as definer owner. Design and verify effective function
  ownership and narrow privileges for the new database.
- A close wrapper previously had a login-capable owner; a no-login owner was locally verified in the
  old implementation, but deployment and the overall closing protocol were not verified. Review the
  corresponding boundary in the new design.

## Design and acceptance still required

- Review the lock graph, revocation, retries, bid identity retention, both soft-close modes, staggered
  schedules, concurrency and representative near-deadline performance.
- Define the staff action and field permissions, audit projections and redaction, proof access and
  link lifetime; test ownership, inactive users, narrow worker access and connection context reset.
- Complete financial correction and reconciliation workflows, exceptional auction interventions,
  SSE freshness and recovery protocols, operational recovery targets and first-client acceptance.
- Implement and verify fresh synthetic installation setup, authorization, audit, bidding, closing,
  worker retry, operational visibility and end-to-end journeys. Local checks do not establish release
  acceptance.

## Planning cross-check

The accepted [first-release specification](../specs/002-first-release/spec.md) owns product
outcomes; this record owns the implementation and verification gaps below. All are open unless
explicitly described as historical. Old task identifiers are retained here solely to make the
cross-check auditable; prior source-level evidence is available in Git at `db8d129`.

| Earlier tasks | Restart disposition and dependencies |
| --- | --- |
| T001–T002 | Historical setup and review responsibilities; conduct the applicable reviews for the new design. |
| T003–T005 | Historical source inventories and candidate access/audit reviews. Review the new callers and principals; define an effective privilege manifest, audit projections, redaction and security review. |
| T006–T007 | Open: test role-specific audit and redaction, replay/revocation, trusted hosts, routes, indirect callers, workers and live-update boundaries. Depends on the relevant new access and audit design. |
| T008–T009 | Prior concurrency reproductions are historical; the four observed defects above remain open. Complete the auction-row lock direction and lock graph, including all participating writers, revocation, schedules, both closing modes, fresh decision time, replay and representative contention. |
| T010 | Historical decision: existing development data need not be preserved. No database or volume deletion is implied. |
| T011–T012 | Prior verifier covered the removed implementation. Define and test effective role membership, ownership, grants, RLS, direct and indirect privileges for the new schema and workers. |
| T013–T015 | Open: design a fresh synthetic setup, migrations, fixtures and role checks; verify the integrated setup on a disposable database and record evidence. |
| T016–T018 | Prior tests and modeled authorization are historical. Test active and revoked staff, insufficient roles, bidder ownership, private proof and transaction-local context reset against actual new boundaries. |
| T019–T023 | Open: implement reviewed context, staff and bidder authorization, proof access and audit; adapt and verify supported staff and bidder journeys. Depends on the applicable privilege, audit and access designs. |
| T024–T026 | Open: implement and test transaction-safe bids, including both lock orders, eligibility, deadline waits, limits, same/cross-lot concurrency, permanent request identity and result retention, replay authorization, changed payload conflicts, rollback and response loss. Depends on the reviewed transaction protocol and privilege design. |
| T025, T027 | Open: implement and test idempotent closing, bid-versus-close races, sold/passed outcomes, retries, rollback, bounded worker progress and visible stuck finalizing. Coordinate with the bid protocol and worker privilege design. |
| T028–T029 | Open: specify and test atomic action-specific audit and notification outbox effects, deduplication and narrow worker privileges in the new implementation. Email delivery remains outside business transactions. |
| T030 | Open: verify API outcomes, audit, unknown-result recovery, bidder timing guidance and representative peak-load delay after the relevant bid and close work. |
| T031–T034 | Historical preserved-data work was superseded; future operational recovery remains required. |
| T035–T037 | Open: reconcile verified designs and behavior into canonical docs, run applicable checks, record limitations and assess acceptance separately. |
| T038 | Open: implement and verify staff selection, visibility, caps, retries, concurrency and extension behavior for individual and shared soft close, including staggered groups. |

Acceptance depends on a clean synthetic installation, correct role and ownership boundaries, protected
proof and audit, safe bids and retries, reliable closing, both soft-close modes, operational visibility,
and evidence appropriate to each release claim. Financial work also requires reviewed workflows and
permission rules. Schedule design informs the shared transaction protocol; implementation and verification
of the relevant boundaries precede integrated acceptance. Historical test preparation is not verification
of the new system.

The scenario and requirement cross-check covers clean synthetic setup, permissions and ownership,
proof privacy, context reset, privilege boundaries, transaction timing, replay and retry, limits,
audit, worker access and both soft-close modes. Their product outcomes are in the accepted
[first-release specification](../specs/002-first-release/spec.md); detailed session, access and audit
decisions are in [product and architecture decisions](../docs/architecture/decisions.md). The old
checksum-protected migration chain and preserving its controls were superseded by the approved
restart; its behavior is historical and has not been verified for the new system.

## Restart interface review

The retained bidder preview includes catalogue, auction and lot details, simulated sign-in,
registration and bidding, account and invoice screens. The Cloudscape staff preview includes
auction and lot preparation, registration and proof review, bid activity, audit, staff settings and
sample invoice review. These are disconnected prototypes, not evidence of working permissions or
product behavior. The former connected staff shell and its auction, publication, lot, settlement and
invoice integration modules were removed; their source is available in Git at `db8d129` for reference.

The previews do not demonstrate the complete accepted first-release workflows for external buyer
payments and corrections, deposits, seller records and settlements, seller payments, or financial
reconciliation. Staggered shared-close scheduling and its bidder-visible consequences also need
review against the accepted spec. The prototype contains older options and workflow assumptions;
its controls and labels do not establish product decisions. Inventory and design the missing screens
and adapt retained ones against the accepted spec before connecting them; do not infer that removed
integration code fulfilled these outcomes. No screen or requirement has been recreated by this review.
