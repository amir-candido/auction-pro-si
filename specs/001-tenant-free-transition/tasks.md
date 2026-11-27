# Tasks: Tenant-free installation transition

**Inputs**: [spec.md](spec.md), [plan.md](plan.md), [source review](../../docs/architecture/database-and-rls.md#source-baseline-evidence-and-shared-lock-review-2026-11-25), [lock-review evidence](../../docs/evidence/2026-11-25-postgresql-lock-review.md). The three active stories below map to the scenarios in the specification. No optional data model, contracts or research artifacts were supplied.

**Safeguards**: Preserve existing tenant controls until replacements are reviewed, implemented and tested. This task list does not authorize conversion or deletion of an existing database, use of real client data, production changes, or agent-operated deployed AWS verification. The agent may review and make bounded decisions autonomously under the constitution. Record review authorship and evidence; do not claim human approval or bypass an explicit stop condition.

## Phase 1: Setup

- [x] T001 Record the synthetic PostgreSQL baseline, permitted scope and how to run the existing role verifier in `docs/architecture/database-and-rls.md`; do not modify any existing database without authorization. Documentation review only; no database accessed or modified.
- [x] T002 Identify domain, PostgreSQL, security and operations review responsibilities and decisions in `docs/architecture/database-and-rls.md`; named assignment is not a prerequisite. Responsibilities recorded under the 2026-11-26 autonomous delivery decision; substantive reviews remain open.

## Phase 2: Foundational review

- [x] T003 Inventory trusted-host validation, route families, source callers, indirect and external consumers, function ownership, grants, policies, worker paths, and current or legacy stream entry points in `docs/architecture/database-and-rls.md`; for each applicable path record its expected principal, authorization boundary, effective privilege and verification method, including unresolved dynamic or external consumers. Source catalog and signature-level boundary inventory recorded; unknown consumers and exact replacement grants remain open for the affected changes.
- [x] T004 Specify target trusted transaction-local context, staff projections, ownership and replay/revocation rules in `docs/architecture/database-and-rls.md` and identify required security review. Agent design review recorded; implementation-specific checks and verification remain open.
- [x] T005 Review and document action-specific audit fields and redaction rules, including replay and revocation events, in `docs/architecture/database-and-rls.md`; identify required reviewer decisions before implementation. Agent review recorded; exact event mapping, unresolved policy choices and replacement tests remain open.
- [ ] T006 Define and add focused audit and redaction cases in `apps/api/tests/staff-audit-events.test.js` for the reviewed projection, including applicable replay and revocation events; run against replacements before removing existing protections.
  - The former serializer exposed unapproved nested text for all four roles. The incremental positive audit-list projection and filter checks now pass the API audit suite (8 tests including role subtests) on disposable PostgreSQL 16 with synthetic fixtures; API/staff typechecks and staff build passed. A focused bid API test also confirmed an authorized replay and a replay after completed user suspension leave the stored response, bid, audit/outbox counts and lot state unchanged. Concurrent revocation, revocation-event recording, remaining event mappings and alternate paths remain open before closing T006.
- [ ] T007 Add trusted-host and route-boundary verification in `apps/api/tests/public-tenant.test.js` and `apps/api/tests/staff-tenant-context.test.ts`; cover indirect, worker and current or legacy stream entry points identified by T003 in appropriate tests under `apps/api/tests/` and `packages/db/tests/`.
  - Preparation: on a new disposable PostgreSQL 16 cluster with migrations 001–074 and synthetic seed, public host tests passed 7/7, staff tenant-context tests passed 6/6, the new worker entry/direct-table check passed, and WebSocket handler and subscription tests passed 6/6 and 2/2. These cover host override and reserved names, rollback context reset, four worker entry privileges and a subsequent subscription after revocation. T007 remains open for the remaining indirect, worker and stream paths and replacement boundaries; the mock revocation test does not verify delivery to existing subscriptions or deployed ingress.
  - The legacy bidder subscription query was also fixed and verified on the synthetic database to deny a suspended user and a mismatched registration/profile owner. Existing connections and later delivery remain unverified.
  - The source effective-privilege case now checks 27 inventoried close, email, broadcast and settlement worker or legacy signatures: worker execution is allowed and app execution denied, and direct worker reads of the three outbox/job tables remain denied. The focused case passed on PostgreSQL 16 with migrations 001–074. This is not execution coverage of each function, a complete privilege manifest, or verification of replacement boundaries.
- [x] T008 Add synthetic barrier cases for observed bid, close and revocation schedules in `packages/db/tests/place-bid-function.test.js` and `packages/db/tests/lot-closing-functions.test.js`; record observed results in `docs/architecture/database-and-rls.md`. Source schedules reproduced; all three cases remain TODO until the replacement passes.
  - On disposable PostgreSQL 16 with migrations 001–074, the bid accepted after a lot-lock wait passed its deadline, and accepted after a committed user suspension. A batch-versus-direct close schedule produced PostgreSQL deadlock `40P01`. The tests are TODO until the replacement passes; they are not passing safeguards.
- [ ] T009 Develop the agreed auction-wide transaction-scoped advisory lock direction for both closing modes, including all participating paths, cross-auction revocation, deadline interaction, settings, interventions and staggered scheduling. Review the complete lock graph from PostgreSQL and auction-domain perspectives, post-lock decision time and retry protocol; measure representative contention and near-deadline delays. Record decisions and evidence in the bid and close contracts. The direction is agreed; the detailed protocol and its verification are not complete.
  - Agent protocol candidate: an installation-wide shared/exclusive revocation gate precedes the per-auction exclusive advisory lock. The contracts record the candidate, coverage requirements and open decisions. A synthetic 5 ms advisory-lock microbenchmark and a 32-request bid probe measured queueing but are not representative bid/close capacity or near-deadline evidence. Complete the full graph, participating writers, both closing modes and representative verification before implementation.
- [x] T010 Superseded: the product owner confirmed existing development data need not be preserved; no preserved-data transition is required.

**Checkpoint**: Review evidence and decisions needed for an implementation increment must be recorded before that increment changes the corresponding safeguard. Synthetic test preparation may proceed before all reviews; human approval cannot be assumed.

## Phase 3: User Story 1 — Fresh synthetic installation

**Goal**: An operator builds and operates a tenant-free synthetic installation using the supported migration chain.
**Independent test**: Run the full migration chain and revised fixture on a new disposable synthetic database; role verification checks the expected policies, ownership and grants and operation requires no tenant selection. Story completion depends on the shared reviewed replacements in US2 and US3.

- [x] T011 [US1] Add role-verifier regression coverage that detects missing protection, ownership or worker restrictions even without a `tenant_id` column in `packages/db/tests/tenants-migration.test.js` and `scripts/db-verify-roles.js`. Synthetic tenant migration suite passed 7/7 and `npm run db:verify:roles` passed; the explicit inventory reflects the source baseline, not the T012 target manifest.
- [ ] T012 [US1] Develop the explicit replacement privilege manifest from the T003 inventory and update the protected-object inventory and effective privilege checks in `scripts/db-verify-roles.js` to match it; verify actual callers and resolve affected unknown consumers before narrowing grants.
  - Increment: the source role verifier now rejects superuser status for each application, migrator, system-function and worker role as well as `BYPASSRLS`; PostgreSQL superusers bypass RLS even when the latter attribute is false. A regression checks all four roles without changing cluster privileges. The synthetic migration suite passed 8/8 and `npm run db:verify:roles` passed on PostgreSQL 16 with migrations 001–074. The target manifest and caller review remain open.
- [ ] T013 [US1] Add a single-installation synthetic fixture and update seed coverage in `packages/db/seeds/dev-tenants.sql` and `packages/db/tests/dev-tenants-seed.test.js`, preserving legacy fixtures until reviewed replacements work.
- [ ] T014 [US1] Append reviewed fresh-build migration changes under `packages/db/migrations/` and update the migration and seed commands in `scripts/db-migrate.js` and `scripts/db-seed.js` as needed, without modifying applied migration history.
- [ ] T015 [US1] Verify a clean synthetic build and role checks; record commands and outcomes in `docs/local-development.md`.

## Phase 4: User Story 2 — Authorized staff and bidder access

**Goal**: Active staff and bidders have only permitted installation and resource access, including private proof access.
**Independent test**: With synthetic identities and a reused connection, staff revocation, insufficient privilege, cross-bidder access and private-proof access all fail or succeed as specified, without relying on tenant selection.

- [ ] T016 [P] [US2] Add active, inactive, revoked and insufficient-role authorization cases to `apps/api/tests/staff-auth.test.ts` and `apps/api/tests/staff-identity.test.ts`.
  - Increment: staff tenant context now rechecks the current user status inside its transaction; a synthetic test verifies denial when suspension commits after identity resolution but before context lookup. The context suite passed 7/7, audit API suite passed 8 tests, and API typecheck passed. The later concurrent-revocation window, installation-wide replacement, and remaining role cases remain open.
  - A separate synthetic case removes an active membership after identity resolution and before context lookup; the existing lookup denies it. On a fresh PostgreSQL 16 database with migrations 001–074, `node --experimental-strip-types --test apps/api/tests/staff-tenant-context.test.ts` passed 8/8. This does not test an authorization decision concurrent with revocation or the replacement access model.
  - A synthetic role downgrade committed after identity resolution is reflected in the subsequent legacy context lookup. On a fresh disposable PostgreSQL 16 database with migrations 001–074, the same context suite passed 9/9. This does not establish operation-level denial or concurrent role-change ordering; T016 remains open.
- [x] T017 [P] [US2] Add cross-bidder registration and proof access cases to `apps/api/tests/auction-registration.test.js` and `apps/api/tests/bidder-proof-upload.test.js`.
  - Existing cases deny another bidder's registration/readiness and access to another registration's upload path. Added a case in which a second bidder with their own registration attempts to complete the first bidder's upload reference; it is denied, and the owner can still complete it. Both suites passed 9/9 on a fresh synthetic PostgreSQL 16 build with migrations 001–074 and the development seed. These exercise the legacy boundary and must be rerun against the replacement; they do not establish direct database or proof-view coverage.
- [x] T018 [US2] Add transaction-local context reset and role/policy coverage to `packages/db/tests/bidder-registration-schema.test.js` and `packages/db/tests/proof-deposit-schema.test.js`.
  - The existing suites cover grants, forced policies and denied access; added reused-connection checks after registration rollback and proof commit, verifying all four context values clear and protected rows are hidden. Both suites passed 13/13 on a fresh synthetic PostgreSQL 16 build with migrations 001–074. These checks describe legacy controls and must be adapted and rerun for reviewed replacements.
- [ ] T019 [US2] Implement reviewed transaction-local context and connection reset in `apps/api/src/staff-tenant-context.ts` and appended migrations under `packages/db/migrations/`; satisfy T018 before retiring corresponding controls.
- [ ] T020 [US2] Implement reviewed installation-wide staff identity, active access and role checks in `apps/api/src/staff-auth.ts` and appended migrations under `packages/db/migrations/`; satisfy T016 and obtain relevant security review before retiring corresponding controls.
- [ ] T021 [US2] Implement reviewed bidder identity and registration ownership in `apps/api/src/bidder-auth.ts` and appended migrations under `packages/db/migrations/`; satisfy T017–T018 before retiring corresponding controls.
- [ ] T022 [US2] Implement reviewed proof ownership, staff permissions and required audit in `apps/api/src/bidder-proof-upload.ts`, `apps/api/src/staff-proof-review.ts` and appended migrations under `packages/db/migrations/`; satisfy T017, T018 and T006 before retiring corresponding controls.
- [ ] T023 [US2] Update authorized staff and bidder flows in `apps/staff-web/src/` and `apps/bidder-web/src/` and verify no tenant selection remains in the supported journey.

## Phase 5: User Story 3 — Correct bids and closing

**Goal**: Bidding and close decisions preserve transactional correctness under concurrency and revocation.
**Independent test**: Synthetic concurrent bids and closes enforce the approved lock/deadline protocol, idempotency, limits, audit and worker privileges, with no duplicate outcome or accepted late bid.

- [ ] T024 [P] [US3] Extend database concurrency and idempotency coverage in `packages/db/tests/place-bid-function.test.js`, including both closing modes, same- and cross-lot bids, bidder limits, both orders of revocation and bidding, lock waits, post-lock deadline decisions, safe retries after an unknown result, long-delay accepted and rejected replay without expiry, simultaneous identical requests, changed-request conflicts and rollback without partial bids. Run against a disposable PostgreSQL database.
  - Increment: accepted and rejected requests aged 400 days replayed their original result with unchanged bid state on disposable PostgreSQL 16 with migrations 001–074 (2/2 focused cases). The legacy expiry was also placed in the past; this proves only that the existing function still replays retained rows, not permanent retention or protection against deletion. The target must remove expiry and these cases must be rerun against it; the remaining schedules are open.
  - After a second bidder changed the lot, the aged accepted and rejected replays still returned their original result without changing bid state or audit, email or broadcast counts (2/2 focused cases). The full source bid suite passed 49 tests with one skipped probe and two expected TODO failures reproducing the known deadline and revocation defects; a first run omitted required administrator and worker URLs and was rerun with both configured.
  - The rollback case now retries the same request identity after the initial transaction aborts, then retries again: one bid and one request record remain, and the second retry returns a duplicate. The focused synthetic PostgreSQL 16 case passed; this exercises a known rollback, not an actual lost commit response or the replacement protocol.
  - A separate synthetic case discards a committed response, closes the original connection and retries on a new connection; it recovers the accepted result with one bid and one request record. The focused case passed. It simulates response loss after a confirmed commit rather than injecting a network failure during commit, and must be rerun against the replacement.
- [ ] T025 [P] [US3] Extend close, retry, finalizing and bid-versus-close cases in `packages/db/tests/lot-closing-functions.test.js` and `apps/api/tests/close-worker.test.ts`.
  - A synthetic barrier case now holds the first direct close open while a second close waits, then checks one sold outcome, one winner count, one sold audit and one winner email; it passed on PostgreSQL 16 with migrations 001–074. The earlier full close suite passed 12 active cases and reproduced the known batch/direct deadlock in its TODO case. Batch, bid-versus-close, finalizing and replacement-protocol coverage remain open.
  - The same barrier also covers rollback of the first close: the waiting close then finalizes once with the same count, audit and email assertions. Both commit and rollback schedules passed (2/2) on the synthetic baseline.
  - A bid-versus-close barrier in `place-bid-function.test.js` holds a pre-deadline accepted bid while a direct close waits across the deadline. With soft close disabled, the source close returned `LOT_NOT_DUE` after the deadline; the desired sold outcome is a TODO until post-lock time is implemented. An initial probe inadvertently enabled default soft close and was cancelled; the corrected probe disables it and bounds both statements. This does not test either soft-close mode or the replacement.
- [ ] T026 [US3] Append reviewed bid function changes under `packages/db/migrations/`, preserving the approved T009 lock and deadline protocol and tenant-free idempotency, including permanent committed request identity, comparison data and result retention. In the same migration, stop the bid function writing an expiry and remove the idempotency expiry column and constraint; verify T024 and existing safeguards on a disposable PostgreSQL database before applying the migration elsewhere.
- [ ] T027 [US3] Append reviewed close function changes under `packages/db/migrations/` in coordination with T026, preserving the approved T009 protocol; verify T025 and existing close safeguards.
- [ ] T028 [US3] Append reviewed action-specific audit and outbox changes under `packages/db/migrations/` in coordination with T026 and T027; verify T006 and transactional notification deduplication.
- [ ] T029 [US3] Append reviewed narrow worker privilege changes under `packages/db/migrations/` against the T003 manifest; verify effective privileges with `scripts/db-verify-roles.js` and T012.
- [ ] T030 [US3] Verify API bid outcomes and audit in `apps/api/tests/bid-placement.test.js` and `apps/api/tests/staff-audit-events.test.js`, including unknown-result recovery and safe retry; verify bidder-facing timing guidance and test peak-load delays near closing. Record transaction evidence in `docs/architecture/bid-transaction.md` and `docs/architecture/lot-closing.md`.

## Phase 6: Superseded preserved-data work

The product owner has decided existing development data can be discarded. The following tasks are no longer in scope; checked means superseded, not implemented or verified.

- [x] T031 [US4] Define representative populated synthetic records and reconciliation assertions in `packages/db/tests/tenants-migration.test.js`, covering ambiguous multi-client datasets and required preserved relationships. (superseded)
- [x] T032 [US4] Implement and verify reviewed populated-upgrade mappings in appended migrations under `packages/db/migrations/`, including historical proof references and notification deduplication. (superseded)
- [x] T033 [US4] Rehearse synthetic backup, upgrade, restore and external-effect reconciliation and record commands, evidence and remaining gaps in `docs/architecture/database-and-rls.md`. (superseded)
- [x] T034 [US4] Record named security and operations review outcomes and any environment-specific data owner decision in `docs/architecture/database-and-rls.md`; keep actual environment execution separately authorized. (superseded)

## Phase 7: Cross-cutting completion

- [ ] T035 Reconcile verified authorization, bid, close and recovery decisions in `docs/architecture/database-and-rls.md`, `docs/architecture/bid-transaction.md` and `docs/architecture/lot-closing.md`.
- [ ] T036 Run applicable local database, API and application checks and the documentation status check; record commands, outcomes and remaining gaps in `specs/001-tenant-free-transition/tasks.md`.
- [ ] T037 Assess the completed change against `specs/001-tenant-free-transition/spec.md`, record outstanding acceptance and select the next delivery priority in `specs/001-tenant-free-transition/tasks.md`.
- [ ] T038 Plan and verify first-release auctioneer selection, bidder and staff visibility, and correct shared and individual soft-close behavior, including concurrent bids and closing, extensions, caps and retries. Track any implementation outside this transition as a first-release dependency; do not assume both modes are implemented or accepted.

## Dependencies and execution order

- T001–T002 establish the baseline and review responsibilities. T003–T010 produce shared evidence, tests and decisions; T008 can investigate before T009, but its results do not themselves constitute approval.
- T011–T014 can be designed incrementally after relevant review; T015 requires the integrated replacements from US2 and US3. US1 is a synthetic baseline milestone, not a releasable feature by itself.
- T016–T018 and T006 precede their respective replacement tasks T019 and T020–T022. Each replacement requires its applicable review and passing tests before retiring the corresponding legacy controls. T023 depends on the replacement access path.
- T024–T025 precede T026 and T027; those changes require the T003 manifest and T009 protocol review. T028 requires T005–T006 and coordinated bid/close changes. T029 requires T003 and T012. T030 verifies the integrated result.
- T010 and T031–T034 are superseded by the existing-data decision.
- T035–T037 follow the relevant implementations, verification and recorded reviews. Test tasks can identify defects requiring iterative changes to preceding tasks.

## Parallel examples and implementation strategy

- US1: T011 and synthetic fixture design for T013 can be investigated separately, but coordinate shared schema assumptions before edits.
- US2: T016 and T017 touch different test files and may proceed independently; T018 is separate database coverage.
- US3: T024 and T025 target different test files and may proceed independently, with agreed coordination on shared fixtures.

First milestone: establish the reviewed synthetic baseline and test cases (T001–T011); it is not a release claim. Deliver and verify the access and transaction replacements incrementally while legacy protections remain in force. Complete the three active stories and cross-cutting review before claiming the feature outcome.

**First-release follow-on:** Invoicing, payment collection, seller settlement and staggered scheduling
are required by the product owner’s 2026-11-26 scope decision. Specify, plan and verify those
capabilities separately; account for staggered scheduling in the closing review and capacity planning.
The payment collection method remains open, and automatic capture is not authorized by this decision.
See [first-release sequencing](../../docs/Architecture.md#first-release-scope-and-sequencing).
