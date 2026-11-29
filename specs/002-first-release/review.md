# Transition reconciliation and next issue group

**Status:** Draft for review, 2026-11-28. No GitHub issues have been created or changed. This is a proposed mapping, not transfer of live ownership: the [transition ledger](../001-tenant-free-transition/tasks.md) remains active, including all evidence and unchecked work. References P1–P9 below are draft issue identifiers, not tracker links. The product owner accepted the [product spec](spec.md) version 0.1 on 2026-11-28; the proposed testing seams, mapping and issue breakdown remain for review.

## Ledger mapping

The following mapping accounts for every ledger task. Completed source-review or test-preparation tasks retain their checked status and limitations in the ledger; they do not establish replacement or release verification. Proposed issues are scoped for review and may be split during design. Work beyond the next deliverable group is mapped to a spec outcome and remains in the ledger until an approved issue owns it.

| Ledger | Destination and remaining responsibility |
| --- | --- |
| T001–T002 | Baseline and review responsibilities completed as recorded; substantive reviews remain in P1–P3 and later replacements. |
| T003–T005 | Completed source inventory and initial access/audit reviews; unresolved consumers, exact grants, event mapping and replacement checks go to P1, P3 and P4. |
| T006 | Audit and redaction cases and remaining event mapping: P4; replacement-specific checks also accompany P5–P7. Existing projection evidence does not complete this work. |
| T007 | Host, route, indirect caller, worker and stream boundaries: P1 for inventory; P3 and P5 for replacement verification; spec live-update outcome for future SSE entry paths. |
| T008 | Completed reproduction of source schedules; defects remain open in P2, P6 and P7. |
| T009 | Complete protocol and performance review: P2, including staggered groups, both closing modes, participating writers and revocation. |
| T010 | Superseded by existing-development-data decision; no destructive action authorized. |
| T011 | Completed baseline verifier regression; target manifest remains P1 and P3. |
| T012 | Replacement privilege manifest and effective verification: P1 and P3, with affected callers reviewed before narrowing. |
| T013–T015 | Single-installation fixtures, fresh-build migrations and integrated role/build verification: P8; existing controls and fixtures remain until replacements work. |
| T016 | Staff authorization and concurrent revocation cases: P5; test model must be adapted to the actual protected decision point. |
| T017–T018 | Completed legacy ownership and context tests; adapt and rerun on replacement in P5 and P8, including direct database and proof viewing gaps. |
| T019–T023 | Context, staff and bidder access, proof and supported application journey replacements: P5; preserve controls until reviewed and tested. Split implementation into bounded subissues after reviewed design identifies safe seams. |
| T024 | Bid concurrency, idempotency and retry cases: P6 after P2; prior retained-row and response-loss simulations do not establish the replacement. |
| T025 | Close, retry, finalizing and bid-versus-close cases: P7 after P2; existing direct-close cases do not establish the worker protocol. |
| T026 | Transactional bid replacement and permanent request retention: P6, gated by protocol and relevant privilege review. |
| T027 | Transactional close replacement: P7, coordinated with P6 and the approved protocol. |
| T028 | Action-specific transactional audit and outbox, including deduplication: P4 defines projections; P6–P7 implement and verify their respective transactional effects. |
| T029 | Narrow worker privileges: P3 and P7. The wrapper owner fix is locally verified as described in the ledger; target manifest and full close protocol remain open. |
| T030 | Integrated API outcomes, audit, retry, bidder guidance and peak-load evidence: P9. |
| T031–T034 | Superseded preserved-data tasks, not implemented or verified. Future operating installations still need recovery planning. |
| T035–T037 | Reconcile verified contracts, run applicable checks and assess transition acceptance: P9, with durable documentation updated incrementally. |
| T038 | Both soft-close modes, configuration, visibility, caps and concurrency: design in P2; implementation and release verification remain first-release work under the product spec, including P6–P7 only to the extent their reviewed scope safely supports it. Do not claim completion from protocol design alone. |

### Acceptance and dependency cross-check

- Transition scenario 1 and FR-001, 004–007: P1, P3 and P8 preserve controls and relationships, append migrations, verify callers and fresh synthetic installation, and record review and evidence. P9 assesses the integrated outcome.
- Scenario 2, inactive/insufficient access, ownership, private proof, pooled context and FR-002: P5 and P8, supported by P1, P3 and P4. The reviewed access direction, browser-session direction and audit/exposure rules remain binding; link lifetime, complete matrix, security and operations findings remain open.
- Scenario 3, post-lock deadline, replay and unknown result, limits, revocation, audit/outbox, closing and FR-003/008: P2 and P6–P7, with integration and timing evidence in P9. Both closing modes and bidder/staff visibility also remain first-release acceptance outcomes; tests and design alone do not complete them.
- T001–T002 and T003–T010 are the baseline and shared evidence sequence; T008 is already a source reproduction. T011–T014 build incrementally after applicable review; T015 requires integrated access and transaction replacements. T016–T018 and T006 precede relevant replacements; T024–T025 precede replacement behavior, while T003/T012 and T009 gate applicable privilege and transaction changes. T028 is coordinated with bid/close; T029 depends on the manifest and verifier. T030 and T035–T037 require relevant implementation and evidence. T010 and T031–T034 are superseded. T038 spans review and later first-release delivery. These dependencies are retained even where the draft issues group test and implementation in one TDD slice.
- The connected journey remains paused pending the transition. The accepted session and SSE directions, current legacy consumers, audit projections and first-release scope are not superseded by this mapping. Financial implementation follows transition; schedule design informs the protocol and capacity review early.

### Defect cross-check

| Observed defect or model | Proposed owner | State |
| --- | --- | --- |
| Bid accepted after lot or proxy lock wait past deadline | P2, P6 | Observed; TODO regressions; no verified fix. |
| Bid accepted after committed suspension | P2, P6 | Observed; candidate gate is test-only, not a fix. |
| Batch/direct close deadlock | P2, P7 | Observed; TODO regression; no verified fix. |
| Close uses stale time after waiting for bid | P2, P7 | Observed with soft close disabled; TODO regression; no verified fix. |
| Staff suspension during modeled authorization | P5 | Synthetic model, not yet an exercised business mutation; adapt to actual protected point. |
| Close wrapper login-capable owner | P3, P7 | Migration 075 / `ab79a55` locally verified as recorded; target privileges and closing remain open; no deployed verification. |
| Bid function chain uses migrator as definer owner | P1, P3, P6 | Observed; replacement and effective privilege verification open. |

## Proposed next deliverable group

Each implementation issue requires its own relevant review, one behavioral red-green-refactor step at a time, and preservation of existing controls. Each test seam below is proposed for review. The review issues are independently verifiable design outcomes, not claims that the product behavior has been implemented. P5–P8 are candidate groupings: split them into separately green, bounded issues once the review exposes safe boundaries; avoid a simultaneous replacement of all protections.

### P1. Review installation callers and target privilege manifest

**Blocked by:** None.  
**Delivers:** A reviewable effective-access manifest for known application, indirect, worker and stream entry points, identifying unresolved consumers and how to check each replacement boundary.  
**Acceptance:** Inventory expected principals, owners, grants, policies and direct/indirect execution; resolve or explicitly gate unknown consumers; identify no-login ownership and narrow worker rights; document verification and remaining security review. Check against catalog and source using synthetic data. Preserve existing grants.

### P2. Review bid and close locking and scheduling protocol

**Blocked by:** None; use P1's evolving caller inventory for affected privilege boundaries.  
**Delivers:** A complete, reviewable auction-row lock and revocation protocol for bids, closes and participating changes, accounting for staggered individual and shared deadlines.  
**Acceptance:** Record participating paths and lock graph, ordering, post-lock time, extensions and caps, replay, revocation, withdrawal and worker progress; reproduce critical schedules with real concurrent synthetic transactions; measure representative contention and near-deadline delays; document unresolved decisions and safe implementation boundaries. A candidate is not a verified fix.

### P3. Verify narrow database role boundaries

**Blocked by:** P1.  
**Delivers:** A role verifier and focused catalog/privilege tests that detect violations of the reviewed manifest, including function owner and worker boundaries.  
**Acceptance:** Exercise direct and indirect effective privileges, RLS bypass and ownership, role membership and callers on a disposable synthetic database; preserve current access until each replacement is reviewed and tested; document what catalog checks do not prove. Use existing role-verifier and database test seams.

### P4. Complete role-specific audit and redaction review

**Blocked by:** None.  
**Delivers:** A reviewed action-specific audit projection and focused denial/redaction cases for staff views and alternate paths.  
**Acceptance:** Cover roles, unknown actions, nested sensitive fields, exports, replay and applicable revocation events; record open denial and retention policies; preserve atomic audit requirements and existing protections. Use API audit and database transaction seams.

### P5. Preserve current access in a tenant-free journey

**Blocked by:** P1, P3, P4 for affected boundaries.  
**Delivers:** Reviewed incremental installation-wide staff and bidder authorization, owned registration and private-proof access without tenant selection.  
**Acceptance:** Deny inactive, revoked and insufficient roles and cross-bidder registration/proof access; verify protected mutation and revocation ordering, audited proof access, direct DB denial, worker limits and reused-connection context reset; exercise supported staff and bidder flows. Preserve old controls until their replacements pass. Split by safely independent protected boundary before implementation.

### P6. Decide bids safely under concurrency and retries

**Blocked by:** P2 and the applicable P1/P3 privilege boundaries.  
**Delivers:** An eligible bidder can submit and safely retry a bid with transactional deadline, limit, result, audit and notification guarantees.  
**Acceptance:** Existing late-wait and suspension regressions pass; cover both lock orders, concurrency and limits, changed and identical requests, unknown result, rollback and permanent retained replay, extension and no side effects on rejection/replay; verify reviewed function ownership and privileges. Use real PostgreSQL transaction barriers plus API outcome tests, with P4's applicable projections.

### P7. Close due lots safely and retry workers

**Blocked by:** P2 and applicable P1/P3 privilege boundaries; coordinate the shared transaction protocol with P6, without assuming P6 must be completed first if a safe independently green seam is identified.  
**Delivers:** A worker closes due lots exactly once with correct sold/passed outcomes and visible failures, even when bids or other closes compete.  
**Acceptance:** Deadlock and stale-time regressions pass; test bid-versus-close, retries, rollback, bounded progress, stuck finalizing visibility, narrow privileges and atomic audit/outbox on disposable PostgreSQL and worker seams. Cover both closing modes as the reviewed supported implementation allows; track any remaining mode work explicitly.

### P8. Build a clean single-client synthetic installation

**Blocked by:** P5, P6 and P7 for the integrated milestone.  
**Delivers:** A fresh synthetic installation built with the supported migration chain and fixture, with no tenant selection in the supported journey.  
**Acceptance:** Append migrations without rewriting history; run clean migrations, fixtures, role verifier and applicable authorization and transaction suites; preserve existing controls until replacements pass; record commands, results and gaps. This milestone alone is not first-release acceptance.

### P9. Assess the integrated transition

**Blocked by:** P4–P8.  
**Delivers:** An evidence-backed assessment of the transition and next delivery priority, with verified durable changes reconciled into architecture.  
**Acceptance:** Run applicable API, database, role, application, concurrency and documentation checks on synthetic setup; assess each transition acceptance condition, including bid retry and timing guidance and representative peak-load delays; record remaining gaps and distinguish local, deployed and release verification. Do not treat a marker gate as a suite result.

## Review requested

Review the product spec and proposed testing seams, the ledger mapping, and the next issue group. Are P5–P8 sized appropriately, and are the blocking edges genuine? Identify any issues to split, merge or reorder before publication. More first-release issue groups will follow this transition group; this is not a complete first-release ticket list.
