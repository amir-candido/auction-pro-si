# AuctionPro roadmap

## Current work

**Paused — connected auction journey.** Pause outcome 3 and all other delivery work while the
tenant model removal below is planned and completed. Existing journey status and evidence remain
recorded below; they do not establish the new model's acceptance.

**Active task 3 · Understand.** Design the data transition from the existing tenant-based schema
to a fresh-buildable installation database. Specify mappings, constraints, policy and context
replacements, migration ordering and verification without changing the implementation. Existing
tenant controls remain effective until replacements are implemented and tested. Any environment
requiring preservation needs an identified data owner and a reviewed migration and recovery plan;
no existing database is authorized for deletion.

**Latest Task 3 increment:** The [route and indirect-entry ledger](../docs/architecture/database-and-rls.md#route-and-indirect-entry-completion-ledger)
maps route families to proposed principals, nested dependencies and verification, including debug
and legacy stream paths. The [context and policy contract](../docs/architecture/database-and-rls.md#chosen-context-and-policy-contract-for-implementation)
selects transaction-local trusted-server context and records the shared-credential threat boundary.
These are design decisions, not implemented protections. Task 3 remains active: complete the
source-version caller and effective privilege manifest, resolve staff projections and bid revocation
lock ordering, and rehearse synthetic cutover and restore before claiming the stated outcome.
The previously used container did not respond on its recorded port and Docker access was denied;
no database was changed. Deployed AWS verification remains user-operated.

**Current review increment:** The [handoff](../docs/architecture/database-and-rls.md#caller-evidence-and-implementation-handoff)
now specifies a conservative action-specific audit projection and replay authorization, and records
source lock edges and the required human review. The endpoint still did not respond and Docker
access was denied; prior catalog observations were not reverified. Task 3 remains active: the
complete effective source-version caller and privilege manifest, approved shared lock graph and
synthetic cutover/restore rehearsal remain outstanding. No replacement controls were implemented.

The user subsequently created a separate persistent synthetic PostgreSQL 16 container, applied
migrations 001–074 and passed the existing role verifier. Host-access read-only catalog inspection
corroborated selected function privileges; the complete manifest and rehearsal remain open. See the
[fresh baseline observation](../docs/architecture/database-and-rls.md#caller-evidence-and-implementation-handoff).

**Further Task 3 planning:** The [staff projection and revocation proposal](../docs/architecture/database-and-rls.md#proposed-staff-projections-and-revocation-decision-points)
sets a minimum role/field baseline and a candidate serialization rule, including bid replay and
the agreed post-lock decision time. Source migration 039 reads bidder status before its advisory
lock and shows a `now()` deadline check; effective rewritten behavior is not established by this
observation. The [handoff](../docs/architecture/database-and-rls.md#caller-evidence-and-implementation-handoff)
records direct source callers, manifest requirements and staged verification. Exact bid lock order,
safe audit fields, effective caller/grant manifest, required human transaction review and synthetic
cutover/restore remain open. These proposals have not been implemented or tested; Task 3 remains
active and no existing controls or databases were changed.

**Source catalog and lock review, 2026-11-25:** The running synthetic PostgreSQL 16 container
was inspected read-only; all 74 recorded migration checksums match the repository. The
[review and source catalog](../docs/architecture/database-and-rls.md#source-baseline-evidence-and-shared-lock-review-2026-11-25)
record function and role privileges, policies, candidate source callers and concrete potential bid,
close and staff wait cycles. The effective bid uses `now()` rather than the agreed post-lock wall
clock. Audit fields, staff projections and replay/revocation are documented as design baselines,
not verified controls. Task 3 remains active: classify every caller and intended privilege, complete
and obtain human approval of the shared lock and timing protocol, assign the security and operations
reviews, and rehearse synthetic transition and restore before claiming its outcome. No database
was converted and no replacement controls were implemented. Deployed AWS remains user-operated.

**Caller and transaction handoff:** The [source caller classification](../docs/architecture/database-and-rls.md#source-caller-classification-and-transaction-review-handoff)
adds incoming function and trigger candidates and migrator execute rights to the catalog. Two worker
entries have no caller identified by the lexical scan; external and dynamic consumers remain open.
Concrete bid, close, staff and revocation schedules now define the human review and concurrency-test
handoff. The expected privilege manifest, named human approvals, replacement verification and
synthetic cutover/restore rehearsal remain outstanding. Task 3 stays active.

## Tenant model removal — ordered tasks

Complete these tasks in order before resuming the connected auction journey. Detail each task when
it becomes current, record observed checks and unresolved gaps, and retain explicit stop conditions
and deployed-AWS guardrails. Removal of tenant isolation does not remove the need for staff and
bidder authorization, private evidence, auditability or auction correctness.

1. **Done · Understand — Set the destination and inventory dependencies.** Define the
   installation and data-preservation decisions; inventory tenant concepts across product,
   architecture, code, database, tests and operations. Classify each dependency for removal or
   replacement. Check that the destination and open decisions are understood before proceeding.
2. **Done · Understand — Reconcile governing vision, architecture and rules.** Reconcile the
   product vision, architecture, detailed specifications and project instructions with the chosen
   model. Specify staff access, bidder ownership, private proof, audit and narrow worker access
   without tenant context. Keep historical evidence recognizable as historical. Review the new
   security and data boundaries and search for conflicting current requirements.
3. **Active · Understand — Design the data transition.** Specify removal of tenant records,
   identifiers, keys, policies and context, and replacements for configuration and authorization.
   Decide how staff and bidder records map to the new model, how fresh installations are built,
   and, if existing data must survive, the migration and rollback or forward-fix strategy. Review
   migration ordering, runtime grants and restore approach before implementation.
4. **Planned · Build — Replace identity and authorization boundaries.** Remove tenant resolution,
   selection and membership dependencies in favor of reviewed installation-wide staff roles and
   resource-specific bidder authorization. Test authentication, inactive and insufficiently
   privileged staff, revocation, cross-user access, connection reuse and private proof access.
5. **Planned · Build — Remove database and auction-operation dependencies.** Apply the reviewed
   schema transition and adapt database functions, audit, outbox and narrow worker interfaces.
   Preserve bid and close transaction boundaries, idempotency, locking, deadlines, winning limits
   and audit. Review protected changes; test fresh setup, any required upgrade, privileges,
   concurrency, rollback and outcomes.
6. **Planned · Build — Remove application and operations dependencies.** Update API contracts,
   staff and bidder interfaces, configuration, seeds, scripts and local and operational guidance.
   Remove tenant selection and setup after replacement access paths work. Build and test the apps
   and API and exercise the available connected journeys with synthetic data.
7. **Planned · Sweep — Verify the new baseline and resume delivery.** Run applicable local suites,
   demonstrate a clean synthetic installation and the connected staff-to-catalogue journey, and
   review backup, restore, private storage and deployment boundaries. Reconcile release acceptance
   criteria, record human reviews and remaining gaps, and select where to resume the paused journey.

**Task 2 progress:** The user approved the proposed installation-level boundaries. The product
vision, architecture overview and project rules now describe the tenant-free target; the detailed
specifications identify their tenant-specific material as legacy pending reconciliation. Those
specifications and learning and operational documentation still require detailed revision, and
protected implementation changes remain subject to the explicit stop conditions in project rules. The existing
implementation has not changed or been verified against the target. The transaction and database
summaries now distinguish legacy context from the target idempotency boundary; the live-update
proposal no longer selects a tenant. The database learning lesson and local setup explicitly identify
their current tenant fixtures as legacy. The main legacy tenant sections in the detailed specifications are also labeled at the point of use,
and the auction-rule idempotency examples use the target boundary. These are documentation changes,
not implementation verification or release acceptance.

**Further review, 2026-11-25:** Corrected learning material that presented tenant retention or
tenant-based idempotency as the target, labeled current request walkthroughs, and marked legacy
tenant steps in the auction and close-worker rules. A migration search found distinct policies for
bids and idempotency (015), proof uploads and deposit reviews (010), and outbox and settlement
worker operations (025, 045, 062, 066). These are not interchangeable tenant filters: review their
ownership, permission, operation and worker-scope effects individually, including later migrations,
before choosing replacements. Composite keys also enforce resource relationships; preserve those
relationships independently of tenant IDs. This search is an inventory, not a complete policy or
grant audit, a change to implementation, or evidence that replacement protections work.
`npm run docs:status-check`, `git diff --check` and the learning-site production build passed;
the build reported a non-fatal Docusaurus update-check config-store access failure.

**Further boundary review:** The [database specification](../docs/architecture/database-and-rls.md#tenant-free-protection-review)
now records the distinct purposes observed in initial profile/registration, proof, bid and worker
policies and the target checks they require. Migration 008's initial profile and registration
policies are tenant-only; migration 010 additionally checks actor and ownership or membership, and
015 adds bidder and registration checks. Later policy and grant review remains necessary. The current
host resolver uses `Host` and permits an override in local/test and explicitly enabled dev; production
proxy trust remains unverified. The legacy WebSocket subscription check uses tenant, auction and
actor data; it does not establish the target SSE revocation protocol. Host and stream review criteria
are now recorded in the architecture and live-update specifications. These are source observations,
not executed security tests or approval to remove controls.
The documentation status check, diff whitespace check and learning-site build passed; Docusaurus
again reported a non-fatal update-check config-store access failure. No database tests were run.

**Task 2 limits:** Governing documents and examined learning and operational guidance distinguish
the target from legacy recipes. Source review identified purposes that replacement protections must
preserve; it did not establish that a replacement is implemented or verified. Detailed schema,
effective grants, policy and context decisions, host and stream implementation, and focused security
checks carry forward to tasks 3–7. In particular, migration 041's proof-intent update policy checks
old-row ownership but its new-row check does not repeat that ownership test; assess actual app-role
update capability and relationship integrity, with focused tests, before changing the boundary.
Additional conflicts discovered during transition must be reconciled at their point of use.

**Task 3 starting checks:** The migration runner records filenames and checksums and applies each
migration in a transaction; applied history must be preserved. Design fresh builds and sequence
replacement authorization before removal, then verify effective policies, grants, function ownership,
integrity and transaction behavior on synthetic data. Decide upgrade/restore and rollback or
forward-fix only for identified environments; production and real client data remain separate
decisions. The user-operated deployed-AWS guardrail remains in force.

**Task 3 initial design constraints:** Keep the ordered migration history and append reviewed
transitions; the runner records checksums and wraps each migration and its metadata in a transaction.
Fresh synthetic setup must exercise the complete supported chain and revised seeds. Existing dev
seeds create two tenants, so removing tenant keys cannot silently combine their records: use a new
disposable single-installation fixture for fresh-build testing; do not delete or convert an existing
database without resolving preservation. For any data-preserving transition, first inventory tenant
records, identity and resource relationships and identify the intended installation; ambiguous or
multiple client datasets require a specific reviewed disposition before migration. Preserve identity
provider/pool/subject uniqueness, active staff access and roles, bidder ownership, registration
and auction relationships, existing resource IDs where required, audit history and notification
deduplication. Exact mappings, constraints, transition sequencing and recovery remain to be designed
and tested; these constraints do not authorize a migration.
Source inspection, `npm run docs:status-check` and `git diff --check` passed for this increment;
no database migration or security tests were run.

**Task 3 design increment:** The [data transition design](../docs/architecture/database-and-rls.md#data-transition-design-in-progress)
now proposes identity, staff, bidder, configuration and history mappings; relationship and uniqueness
requirements; staged authorization and schema cutover; and owner-reviewed backup, restore and
reconciliation for any preserved environment. Migration 041 grants app-role proof-intent updates and
042 adds an immutability trigger; ownership and completion still need operation-specific review.
Existing email and broadcast dedupe keys may embed tenant IDs, so replay compatibility needs explicit
testing. This is a proposal based on source inspection, not an implementation or complete effective
policy/grant audit. Task 3 remains active: inventory remaining dependencies and define exact replacement
policies, grants, function/context compatibility and recovery checks before selecting task 4.

**Further Task 3 review:** Migration and source inspection found that the current role verifier
selects protected tables by `tenant_id`; its ownership and worker-privilege checks would become
vacuous after removal. Replace that coverage and test it before relying on it. The transition design
now records operation-specific policy and grant findings, permissive-policy combination, catalog
inspection criteria, wrapper and worker contracts, and existing proof object-key preservation. This
is not a live catalog audit: exact replacement rules and effective privileges still need verification
on a synthetic database, and Task 3 remains active.

**Further Task 3 mapping:** The transition design now maps each existing data group to proposed
tenant-free keys and preservation checks, including composite identity consistency, historical
outbox deduplication, proof object references, invoice counters and migration metadata. It records
a synthetic reconciliation and restore rehearsal; these are planned checks, not completed results.
Local catalog inspection could not run: the default PostgreSQL socket had no server, Docker socket
access was denied, and the installed PostgreSQL package lacked server binaries. No existing database
was changed. Effective catalog inspection and exact policy/grant design remain open.

**Synthetic catalog review, 2026-11-25:** With user authorization, a new disposable PostgreSQL 16
container applied migrations 001–074 and passed `db:verify:roles`. The [database design](../docs/architecture/database-and-rls.md#synthetic-catalog-observation-2026-11-25)
records observed ownership, RLS and execute grants. Seven security-definer functions, including bid
and close wrappers, are owned by the login-capable migrator, and two functions retain `PUBLIC`
execute despite source revokes. Review and correct these against the no-login-owner and least-privilege
requirements during the transition; function behavior and safe ownership changes are not yet verified.
Focused legacy bid, outbox and closing checks passed; proof tests initially had four setup failures
because `API_DATABASE_URL` was missing, then all eight proof tests passed when it was set. These
checks do not verify the tenant-free target. Complete the effective privilege review, replacement
design and recovery plan before advancing Task 3.

**Task 3 function follow-up:** The disposable container was still running. Effective ACL checks
identified the seven login-owned functions and confirmed both runtime roles inherit `PUBLIC` execute
on the increment helper and outbid trigger. A rolled-back experiment showed the migrator's revoke
on the helper is ineffective under `NOINHERIT`, while an owner-role revoke works. The
[function review](../docs/architecture/database-and-rls.md#function-privilege-follow-up-and-replacement-design)
records practical scope, replacement contracts and required negative and transaction tests. No
persistent database change was made. Task 3 remains active: a complete per-operation effective
policy, grant, function dependency and replacement matrix, exact context contracts, and a rehearsed
synthetic cutover/restore remain open; do not treat this design as authorization to remove controls
or as release acceptance. Deployed AWS verification remains user-operated.

**Task 3 policy follow-up:** Effective application policies and table/column grants were inspected
on the running synthetic database. The [operation contracts](../docs/architecture/database-and-rls.md#effective-application-grants-and-target-operation-contracts)
record tenant-only private surfaces, bidder/staff proof and bid policies, and two column grants that
table-level checks miss: registration decision-field updates and bid inserts. The design requires
owner- or permission-scoped replacements and a reviewed transactional bid-only write boundary;
actual callers, nested roles, worker policies and bypass attempts remain to be tested. Shared-role
custom settings are not independent authentication. This catalog review makes no implementation or
security-test claim. Task 3 remains active until its dependency matrix and cutover design are complete.

**Task 3 worker follow-up:** The [worker and context contracts](../docs/architecture/database-and-rls.md#worker-and-context-transition-contracts)
record effective email, broadcast and settlement policy unions, worker entry-point separation,
context restoration concerns and replacement checks. App execution of the generic email queue also
requires caller and authorization review. Existing focused tests do not prove these target contracts;
column-level and indirect privileges, dynamic function dependencies and synthetic cutover/restore
remain open. No database change was made. Task 3 remains active.

**Task 3 claim and queue follow-up:** Effective queue code accepts caller-supplied recipient,
template and payload after a tenant-context match; no direct production API caller was found by
source search, while database functions and tests use it. Email and broadcast claims and examined
completion functions lack per-claim fencing, leaving a possible stale-worker completion after
recovery and re-claim. The [design](../docs/architecture/database-and-rls.md#worker-and-context-transition-contracts)
now specifies bounded business enqueue and fenced replacement interfaces, with explicit external
email-delivery limits. This race has not been reproduced. Synthetic catalog checks found no worker
column SELECT/INSERT/UPDATE on public tables and no CREATE on public schema for app, worker or
PUBLIC. Task 3 remains active; no migration or target behavior has been implemented.

**Task 3 cutover follow-up:** The [execution design](../docs/architecture/database-and-rls.md#cutover-and-recovery-execution-design)
now specifies preflight, isolation of permissive replacements, quiescence, coordinated cutover,
reconciliation and recovery decision gates. Synthetic catalog inspection found no user-defined
sequences or explicit default ACL entries; adapter and context-setter inventories remain subject to
indirect-call review. These are design gates, not a rehearsed migration or approval to alter an
existing database. Task 3 remains active pending completion of the effective dependency review and
implementation-ready verification plan.

**Task 3 dependency follow-up:** The [trigger inventory](../docs/architecture/database-and-rls.md#trigger-and-function-dependency-findings)
records twelve effective application triggers and the behaviors to preserve. Effective function
bodies had no literal `EXECUTE ` match; historical migrations rewrite functions dynamically, so the
full chain remains a fresh-build requirement. Composite keys and indirect callers still require
individual implementation review and tests. Task 3 remains active; this was catalog inspection,
not target verification.

**Task 3 relationship and verification follow-up:** The [source review and verification plan](../docs/architecture/database-and-rls.md#relationship-and-caller-review-2026-11-25)
identify individual auction, registration, bidder, bid, proof, outbox and invoice relationships,
including existing same-auction links that do not establish same-registration consistency. Named
bid, close, readiness and invoice caller chains now have role and transaction checks, and the plan
specifies negative verifier, context reuse, relationship, privilege, transaction and recovery tests.
These are design requirements, not implemented or passed replacement tests. Docker socket access was
denied in this session, so the previously running container's status could not be determined; no
database was used or changed. Task 3 remains active: complete the effective per-operation and indirect
caller matrix, exact replacement policies and context mechanism, and synthetic cutover/restore
rehearsal before considering its outcome complete. Deployed AWS verification remains user-operated.

**Task 3 catalog and context follow-up:** The previously authorized disposable container was
running and was queried read-only. Its 84 foreign keys are validated, non-deferrable, `MATCH SIMPLE`
and `NO ACTION`; partial indexes and 59 non-extension function privileges were also reviewed. The
[follow-up](../docs/architecture/database-and-rls.md#effective-catalog-and-context-follow-up-2026-11-25)
records both worker-executable invoice snapshot signatures, the compatibility wrapper's fencing
dependency, direct readiness helpers and the shared-role context trust boundary. No database or
replacement control was changed. Task 3 remains active: complete the remaining operation and
indirect-caller matrix, exact replacement policies and context mechanism, and synthetic cutover and
restore rehearsal. Deployed AWS verification remains user-operated.

**Task 3 operation mapping:** The [access mapping](../docs/architecture/database-and-rls.md#operation-level-access-mapping-for-implementation)
now connects the existing role checks for auction preparation, proof, registration decisions,
settlement, oversight and exports to specific replacement tests, alongside bidder, public and worker
boundaries. It distinguishes observed API checks from database enforcement and identifies reads
that still need an explicit permission decision. This is source review, not proof of the target
controls. Task 3 remains active; complete route and indirect-caller review, select and test the
replacement boundaries, and rehearse the synthetic transition and recovery in the appropriate build
work. No database or application code was changed in this increment.

**Task 3 staff read follow-up:** The [read-path review](../docs/architecture/database-and-rls.md#staff-read-path-review-and-proposed-permissions)
identifies sensitive proof, deposit and staff-note fields in membership-only readiness responses,
winner identifiers in auction summaries, and overlapping dashboard data. It proposes separate
permissions and projections with role, direct-database and UI compatibility checks. Existing staff
UI validators and renderers consume these responses, so the final field/role contract remains open;
the proposal is not implemented or tested. Task 3 remains active. No database or application code
was changed in this increment.

**Task 3 UI and revocation follow-up:** The same review traces the dashboard's links and the staff
UI's detailed fields. Source inspection shows both summary loaders retain a prior snapshot on any
later error, potentially including authorization denial; this has not been reproduced in a browser.
The proposed Task 4 sequence now includes coordinated response and UI changes, scoped authorization,
role and database tests, and clearing protected views on denial or identity change. Exact field and
role assignments remain open. Task 3 remains active; no application code or database was changed.

**Task 3 identity timing follow-up:** The [identity mapping](../docs/architecture/database-and-rls.md#identity-mapping-and-revocation-timing)
now covers separate staff/bidder pool identities, shared users and preservation of inactive history.
It identifies status reads before business transactions and specifies concurrent revocation tests,
including the bid engine's lock order and proof URL limits. These are source observations and a
proposed contract, not a reproduced race or implemented replacement. Task 3 remains active; no
application code or database was changed.

### Task 1 inventory and decisions

- **Governing design:** [product vision](../docs/AuctionPro_Product_Vision.md),
  [architecture](../docs/Architecture.md), the database, auction, bid, close and live-update
  specifications under `docs/architecture`, and [project rules](../AGENTS.md) contain tenant
  assumptions. Reconcile current guidance; preserve dated evidence as history. The learning guide
  under `docs-site` and local development instructions also need review.
- **Identity and requests:** [public host resolution](../apps/api/src/public-tenant.ts) resolves a
  tenant; [staff context](../apps/api/src/staff-tenant-context.ts) checks a selected tenant and
  membership and sets transaction context. Public and staff routes, bidder and staff services,
  and streaming paths carry tenant context. Remove tenant selection and resolution while replacing
  their staff authorization, user ownership and trusted-host protections deliberately.
- **Database and workers:** 58 migration files reference tenant concepts. Tenant identifiers,
  keys, RLS policies and transaction context extend into auction data, audit, outbox, bidding,
  closing and workers. Design and review the replacement privileges and integrity boundaries before
  changing these; preserve the existing transaction and narrow-worker guarantees.
- **Interfaces and operations:** Staff shell and API contracts carry selected tenants; bidder
  UI, seeds, role checks, local fixtures, tests and documentation also reference tenants. Remove
  obsolete controls and fixtures after their replacement flows are specified and verified.
- **Decisions:** The user confirmed separate provider-operated installations and databases per
  client, and that development databases must be buildable from scratch. This does not authorize
  destroying existing databases or establish a migration requirement for real data; decide that
  separately if an environment requiring preservation is identified.

### Previously current journey work — paused

**Today.** In the connected local staff app, a manager can create a draft auction and lot, edit both, reload and see the saved changes. The user demonstrated this with synthetic data. Database inspection matched the edits and staff audit, including preserved and deliberately changed lot deadlines. Staff can also reconcile a lost create response. The user reported successfully publishing an auction in the connected staff app and viewing the result in the API-backed bidder UI.

**Next.** Review identity and authenticated route wiring, then connect durable bidder registration and terms. The user deferred connected-browser publication role-denial and recovery checks for now.

**How we will know.** In bidder API mode, sign in, register for the published auction, accept the applicable terms, then reload and see the same registration and outstanding requirements. Verify the applicable tenant, user and authorization boundaries.

**Paused outcome 3 · Build.** Connect the first durable bidder registration read/write and terms acceptance in API mode after reviewing identity and authenticated route wiring. The finish line is registration and applicable terms surviving reload, with outstanding requirements visible. Reconcile its authorization boundaries with the tenant removal before resuming. The user deferred outcome 2's connected-browser role-denial and recovery checks, which remain open for release. Settlement operations and invoicing remain paused.

## Status guide

Implemented means a path exists in the named application or service. Locally verified means the specified check passed with synthetic data. Release acceptance requires a named reviewer and the applicable evidence below. All six journey outcomes await release acceptance.

## Milestone 1 — Establish and understand the foundations

**Outcome:** A synthetic local environment exists and the main identity and data boundaries have been reviewed. This does not establish production readiness.

1. **Done — Establish and triage a local baseline.** A disposable database passed role setup, migrations, role verification, seed and 143 database tests. Initial API run had one database-name-dependent failure; a later full API rerun passed 195 tests in a fresh database named `auctionpro`. Builds passed. [Baseline](../docs/evidence/2026-11-15-local-baseline.md), [rerun](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md).
2. **Done — Review identity and isolation principles.** The user accepted the review proposals; detailed production session, origin and stream credential decisions remain open. [Review](../docs/evidence/2026-11-15-identity-isolation-review.md), [session design](../docs/evidence/2026-11-15-browser-session-design.md).
3. **Done — Plan the first integrated journey.** The synthetic journey was planned, not accepted or demonstrated end to end. A synthetic staff-to-bidder-to-close demonstration remains planned; it does not replace separate private proof testing.
4. **Done — Connect local synthetic identity.** Staff and bidder local browser paths were verified using test authentication, not Cognito or production sessions. [Evidence](../docs/evidence/2026-11-15-local-synthetic-identity-progress.md).
5. **Done — Review and enforce draft-auction roles.** The approved role policy passed focused local authorization, persistence and audit tests. [Evidence](../docs/evidence/2026-11-15-draft-auction-authorization.md).

## Milestone 2 — Demonstrate the connected auction journey in order

| Outcome | Implementation and local evidence | Demo finish line | Smallest remaining gap |
| --- | --- | --- | --- |
| 1. Manager prepares a draft auction and lot | Connected UTC forms. User demonstrated create, edit and reload. Local checks matched records and audit. | Reload the saved edits. After a repeated submit or uncertain create, establish what was saved before retrying. | Demo finish line verified locally. Broader staff visual and tenant-switch checks remain for release. |
| 2. Manager corrects and publishes, bidder finds the lot | Existing auction publication function checks settlement readiness and revision, then freezes and audits in one transaction. Focused local tests passed for rollback, stale revision, audit and publication contention. Lot publication is a separate staff action. Synthetic manager API publication and bidder browser discovery of that exact lot verified locally. Staff publication controls are implemented after approval. The user reported successful staff publication and bidder UI verification locally. | Start incomplete, identify and correct missing fields, publish auction then lot. Open that same lot in bidder API mode. Verify draft privacy, role denial, audit and recovery after conflict or uncertain response. | Connected-browser role denial and recovery after a stale revision or uncertain response deferred by the user; remain open for release. |
| 3. Bidder registers and accepts terms | Registration API exists. Local synthetic bidder profile sign-in was demonstrated. The newer bidder registration UI uses demo state. | Sign in, register, accept the applicable terms, reload and see the same registration with each outstanding requirement. | Wire the first durable registration read/write in API mode after reviewing identity and authenticated route wiring. |
| 4. Staff reviews proof, bidder sees eligibility | Proof upload, staff review and registration decision services have focused tests. Private proof needs its own integrated exercise. | Submit synthetic private proof, review as authorized staff and reload the bidder decision and remaining restrictions. Verify isolation and audit. | Connect the registration to its private proof submission and review path. |
| 5. Eligible bidder sees a recorded bid | Bid route, database transaction and transaction tests exist. Newer bidder UI simulates bids. | Accept or reject with audit, replay once after another bid, then read current position separately. Stale state disables bidding until recovery. | Review and correct decision timing and lock order before connecting the bid form. |
| 6. Staff and bidders see a closed lot’s outcome | Close functions and database tests exist. The bounded, one-lot-per-transaction worker model is agreed. | Demonstrate finalizing, reject late bids before worker completion, persist sold/passed once and match both views to database, audit and outbox. | Review the narrow selection interface, permissions and coordination with bids before implementing the worker contract. |

### Evidence and dependencies

- **Preparation.** Migrations 071–074 and focused staff API, lifecycle and database tests cover owner/manager roles, tenant boundaries, draft-only changes, stale edits, lot/audit rollback, precision and contention in both directions. Individual creation is connected. Bulk creation has server coverage and awaits UI review. Responsive layout, tenant switching, broader failures and production migration review remain open. [Staff preparation review](../docs/evidence/2026-11-16-staff-lot-preparation-review.md), [local setup](../docs/local-development.md), [deferred interactions](deferred-edge-cases.md).
- **Lot-create recovery, 2026-11-20.** In headless Chrome, a synthetic auction manager activated Create twice before receiving a response. One POST returned 201 and the pending button was disabled. With that response discarded in the browser, the form showed an uncertainty warning and reloaded the saved R-21 row. A second create failed before transmission. R-22 was absent after refresh and a same-number retry succeeded. A separate authenticated list read found one row for each number. Earlier harness runs created two ordinary setup lots before response interception worked. The refresh-during-pending navigation case remains deferred.
- **Publication to catalogue, 2026-11-20.** The synthetic draft was absent from public listings and both detail reads returned 404. At revision 1 the existing readiness read identified five missing fields (buyer premium, tax rate, tax base, invoice approval mode and payment terms). Publication returned 409 and left draft and configuration unchanged. Correction through the staff API produced ready revision 2. A stale publish returned 409, then publication with revision 2 froze revision 3. Public lots stayed empty until the manager separately published R-21. Chrome followed Upcoming Auctions → auction → View lots → R-21 in bidder API mode. The detail URL matched the staff IDs. Database inspection counted one freeze, one auction publication and one lot publication audit event. Connected staff correction and publication are implemented. The user reported successful publication in the staff app and verified the bidder UI. The specific role-denial and conflict/recovery cases remain unverified. [Publication function](../packages/db/migrations/072_publication_audit_boundary.sql), [lot lifecycle](../packages/db/migrations/068_staff_auction_lifecycle.sql), [staff configuration](../apps/api/src/staff-settlement-configuration.ts).
- **Catalogue.** The user demonstrated explicit refresh, offline warning and recovery on a synthetic public lot in API mode. Broader visual review remains open. Sample mode reads local data. The local proxy covers public and bidder paths and needs review for authenticated auction routes. Synthetic identity and host overrides only verify local wiring. [Bidder app](../apps/bidder-web/README.md).
- **Bidding and closing.** Review shared lock order, fresh reads, lifecycle races, tenant context, authorization, schema, audit and failure reporting. Use one wall-clock decision time after locks for deadline and soft close. Test waiting across the deadline, delayed commit, extension limits, concurrent bids and closing, idempotency retention and late replay. Eligible lots can accept bids during closing before their own deadlines. Check first and last lot transitions, independent commits, fair progress, retry, shutdown and backlog. Scheduled close cadence is one minute. [Bid contract](../docs/architecture/bid-transaction.md#10-canonical-transaction-flow), [auction rules](../docs/architecture/auction-rules.md), [worker contract](../docs/architecture/lot-closing.md#6-worker-architecture).
- **Live updates.** Review and reconcile the earlier refresh-hint instructions with the agreed versioned public SSE snapshots, initial/recovery HTTP reads and commit-ordered checkpoints. Keep private state separately authorized. Review fan-out, buffering, expiry, replay, reconciliation, freshness bound, operating cost and alerts. Check actual browser wiring and the legacy LIVE-1 event_type/type mismatch during replacement. No periodic client polling or WebSockets. See C10 and the [checkpoint direction](../docs/architecture/live-updates.md#agreed-checkpoint-direction).
- **Limits.** Preserve the separate staff prototype and bidder sample mode. Use disposable synthetic data without active workers. Deployed AWS verification stays user-operated. Review additional controls, route exposure and protected behavior under [project rules](../AGENTS.md) before implementation.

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
