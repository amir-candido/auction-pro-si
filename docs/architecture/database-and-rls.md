[Architecture overview](../Architecture.md) | [Active feature](../../specs/001-tenant-free-transition/spec.md)

# AuctionPro Database Schema and RLS Design

**Transition:** Tenant tables, identifiers, policies, keys and context in this document describe the
legacy implementation and are not requirements of the tenant-free target. Do not apply these
examples to a new design without the reviewed replacement described in the
[architecture overview](../Architecture.md#proposed-application-boundaries). Existing controls
remain in force until their replacements are implemented and verified.

**Status:** Proposed detailed schema and isolation design; reconciliation and review remain open.  
**Original document:** Database Schema and RLS Design  
**Rewritten date:** July 1, 2026  
**Primary audience:** Engineering, database, QA, security, and implementation partners  
**Related deployment direction:** [single-instance deployment](../Architecture.md#architecture-single-instance-client-deployment-direction)

**Navigate:** [schema decisions](#3-canonical-schema-decisions) · [tables](#7-platform-and-identity-tables) ·
[RLS](#17-rls-design) · [transaction boundaries](#18-bid-transaction-function-boundary) ·
[tests](#22-automated-test-requirements)

---

### 1. Executive Decision

Each client installation has its own PostgreSQL database. The existing implementation provisions
one tenant and retains tenant-aware keys, RLS and worker controls during the transition. The target
removes the tenant model after replacement boundaries are reviewed and verified.

The existing implementation enforces its tenant boundary with:

```text
application-level authorization
PostgreSQL Row-Level Security
composite tenant-aware foreign keys
SET LOCAL tenant context inside transactions
narrowly scoped system-worker database functions
```

PostgreSQL is the durable source of truth for:

```text
auction state
lot state
accepted bids
retained rejected bid attempts
current bid/current leader
auction registration state
proof-of-payment workflow
deposit review decisions
winning-lot counts
audit events
email outbox rows
exports
final lot outcomes
```

The target database must support correctness, auditability, client data protection, and deterministic bid behavior before convenience or advanced feature breadth.

This document intentionally resolves schema-level ambiguity from the broader spec set. The canonical product choices are:

```text
Two Cognito User Pools, represented through auth_identities.
No separate staff_roles table in product.
No separate winning_lot_counts table in product.
No separate support_access_logs table in product.
Support access is controlled by support grants and audited in audit_events.
Winning-lot counts are stored on auction_registrations.
The legacy bid idempotency boundary includes tenant; the target boundary is auction + lot +
auction_registration + idempotency key, subject to transition and transaction review.
The bids table stores accepted bids only.
Retained business rejections and duplicate attempts may live in `bid_attempts`; durable reporting
of unexpected errors after rollback requires a separately reviewed path.
Advanced reserve workflows are deferred.
Background workers operate through approved functions, not broad direct table access.
```

#### Tenant-free protection review

The following is a design and migration review checklist, not a statement that replacement
policies exist or have passed tests. The cited initial migrations are starting points; inspect all
later migrations, effective grants, role memberships, function owners and policy combinations.
Policies and grants must be assessed per operation, including `USING` and `WITH CHECK`; removing a
tenant predicate does not authorize removing the other protections.

| Area | Existing mechanism to examine | Required purpose in the target |
| --- | --- | --- |
| Profiles and registrations | Migration 008 uses tenant-aware relationships and tenant RLS; close functions add separate policies in 022. | Preserve identity-to-profile ownership, auction-to-registration relationships and appropriate staff access. A tenant-only policy does not establish individual bidder ownership. Check application authorization and any resource policy together. |
| Proof, intents and reviews | Migration 010 combines tenant context with actor, registration ownership or active staff membership; insert and update checks differ. Migration 041 adds bidder-owned upload intents: its update `USING` checks ownership of the old row but `WITH CHECK` only checks tenant and actor type. | Restrict bidder operations to their own registration and staff operations to active users with the required permission. Review whether updates could change ownership or relationships through the app role, independently of the API's current narrower updates. Keep object storage private, authorize each upload/view and audit required access and decisions. Review all operations, relationship checks and object access separately. |
| Bids, attempts and idempotency | Migration 015 combines tenant context with bidder identity or staff membership; bid inserts also check registration relationships. | Preserve private bidder history, permitted staff access and registration/lot consistency. Enforce the target idempotency key and auction rules in the transactional bid path; authorization policies alone do not establish bid correctness. |
| Outbox and workers | Migrations 025, 027 and 045 use function-specific access and recovery policies; 062 and 066 similarly restrict settlement job operations and states. | Preserve bounded, purpose-specific worker interfaces, safe function ownership and search paths, state and lease checks, audit and retries. Do not grant the worker broad application-table access or request roles worker-only execution. Settlement remains paused. |
| Relationships and audit | Tenant-aware foreign keys and audit attribution appear throughout the schema. | Preserve auction, lot, registration, bidder and proof relationships with explicit constraints, and retain actor, resource, action and request attribution without relying on a tenant identifier. |

If resource policies require actor context, derive it from authenticated server-side identity, set it
transaction-locally, fail safely when missing and test reuse after commit and rollback. The exact
policies, context, role grants and migration sequence remain open. Test inactive or revoked staff,
insufficient roles, cross-user access, malformed and missing context, proof access, relationship
integrity and worker/request privilege separation against the effective schema. A shared application
database role and mutable context are not themselves proof of an authenticated end user.

#### Data transition design in progress

**Scope update (2026-11-25):** The product owner confirmed the project has never been in production and existing development data need not be retained. The historical preservation, populated-upgrade and cutover proposals in this document are not requirements for the active transition. Build and verify fresh installations; do not treat this decision as execution of a destructive operation. Future operational backup and recovery remain separate requirements.

This is a proposed transition, not an executable migration or evidence of a safe upgrade. The
complete effective policy, grant and function dependency audit remains open. Preserve existing
tenant controls until the corresponding replacement is in place and verified; never run an
intermediate schema with weaker access. No existing database is authorized for deletion or
conversion by this design.

**Mapping and constraints.** For an identified, reviewed single-client dataset, retain resource
and user IDs and history. Map the selected tenant's company and applicable settlement defaults to
installation configuration, preserving values and change attribution; configure trusted hosts as
installation ingress settings rather than business selectors. A suspended or closed tenant must not
silently become an active installation: resolve its operational status before conversion. Preserve
users and the `(provider, cognito_user_pool_id, cognito_sub)` identity boundary. Map each selected
tenant's staff membership to one installation-wide staff access record per user, retaining role,
status and invitation/disable history; do not promote invited, disabled or removed staff. Map its
bidder profiles to one per user, preserving status and ownership. Preserve registrations, terms,
proof metadata, bids, attempts, outcomes, audit and outbox state. Do not infer user/profile
ownership merely from matching email. Resolve collisions and records shared with other tenants
through an owner-approved disposition, never by silently merging or discarding them.

Replace tenant-bearing keys only after checking actual data and dependencies. Keep unique resource
IDs and meaningful composite relationships: lot to auction; registration to auction and profile;
bid and idempotency record to the same auction, lot and registration; proof and review to the same
registration and bidder; and invoice lines to the appropriate invoice and lot. Retain auction-local
lot number uniqueness, one registration per auction/profile, the target bid idempotency boundary,
invoice-number and counter semantics, and notification deduplication. Validate that the registration
user matches its profile owner and that redundant proof and bid identity fields agree with their
registration; existing separate foreign keys alone do not prove all of those relationships. Inventory
all other composite foreign keys, nullable relationships, indexes, triggers and conflict targets before
choosing the actual replacement constraints. Test violations as well as successful writes.

**Authorization and workers.** Design policies per table and operation, combining authenticated
server-derived actor context with active user and staff permission or bidder ownership as appropriate;
public catalogue reads require their own publication rules. Keep `USING` and `WITH CHECK` consistent
with each operation, and fail closed when context is absent or invalid. Set required context with
`SET LOCAL` inside each transaction and test reuse after commit and rollback. Migration 041 grants the
app role intent updates; migration 042 makes ownership fields immutable, but this does not replace an
operation-by-operation ownership and relationship review, including completion fields. Preserve private
proof storage and authorization of each URL and required audit. Inventory effective grants, inherited
roles, permissive policy combinations, function ownership, `SECURITY DEFINER` search paths and execute
privileges before replacement. Workers retain only narrowly scoped functions, with reviewed state,
lease and retry checks; request roles must not acquire worker-only access. Settlement is paused, but
its existing data and permissions must not be broken or widened by this transition.

**Order and recovery.** Append migrations to the checksum-tracked history; fresh synthetic builds
run the complete supported chain and a new single-installation seed. Do not use the two-tenant seed
as input to an automatic merge. First inventory all dependencies and define replacement authorization,
keys, function signatures, grants and compatible application changes. On a disposable synthetic copy,
introduce and test replacements while the old boundary remains effective, then cut over callers and
schema together under a maintenance boundary that prevents old code or workers from writing against
an incompatible schema. Remove obsolete context, policies, keys and tenant records only after their
replacements and reconciliation pass. Plan transaction and deployment boundaries explicitly; separate
migration transactions do not make an entire multi-step rollout atomic. Verify the full chain and the
supported upgrade from the actual starting version; do not edit applied migration files.

For an identified environment requiring preservation, obtain the data owner's reviewed mapping and
disposition, quiesce writers and workers, take a PostgreSQL-consistent backup including roles and
required WAL, and rehearse restore and migration on an isolated copy. Reconcile row counts and stable
IDs, relationships, audit, outstanding jobs, proof object references and bid/close outcomes. Existing
email and broadcast dedupe keys can contain the tenant ID: preserve replay compatibility across the
cutover or use a reviewed mapping that prevents duplicate notifications, including queued and retried
rows. Verify object availability and permissions without exposing private URLs. Decide before cutover
whether rollback restores the pre-cutover database and compatible application with a plan for any
post-cutover writes and external effects, or whether a tested forward fix is required; a database
restore alone cannot undo delivered email. Resume traffic only after reconciliation and authorization,
transaction, worker and recovery checks pass. Production, real data and deployed AWS operations need
their separate approvals and user-operated verification under project rules.

The design still needs a complete effective-schema inventory, exact replacement policies and grants,
function and context compatibility plan, and a rehearsed recovery procedure before implementation can
be considered safe. No security or migration tests are claimed here.

#### Further policy and cutover review

The following observations come from migration and source inspection, not a live catalog audit:

| Surface | Observed boundary and transition requirement |
| --- | --- |
| Staff and private registrations | `staff-tenant-context.ts` checks active user, tenant and membership before returning a role; migration 008's app policies on profiles and registrations are tenant-only and the app has select/insert grants. Replacement staff authorization must check active user, active installation access and the operation's required role; bidder access must constrain both reads and writes to the authenticated owner. A new RLS policy cannot merely remove the tenant predicate and rely on the old API checks. |
| Public catalogue and sensitive tables | Public reads currently set actor type `system` using the same app database role; migration 005 grants app access to auctions and lots under tenant policies. Audit select (037), outbox select (027), invoice and line select (061), and settlement-job select (066) also exist. Define a publication-limited public read surface and separate staff/owner access to private rows and sensitive columns; do not make `system` a general private-data bypass. Review identity lookup grants separately, including the authentication bootstrap. |
| Proof | Migration 010 grants app select/insert/update on uploads and select/insert on reviews, with distinct bidder/staff predicates. Migration 041 grants intent updates, and 042 protects specified fields with a trigger. Replacement policies must check both old and new row ownership and authorized staff permissions; retain immutability and validate the completion upload belongs to the same registration and bidder. Test direct app-role operations as well as the API and storage paths. |
| Bids | Migration 015 gives app reads and a column-limited bid insert under bid-specific policies; migration 055 wraps `place_bid` and revokes app access to its inner function. Map the effective final function chain, column grants, triggers and policies before changes. Retain a single transactional decision, appropriate bidder and staff history visibility, exact idempotency semantics, locks, audit and outbox effects. Test direct privilege bypass attempts, replays and concurrency. |
| Worker functions | Migration 022 gives the no-login system-function role table privileges and RLS policies used by closing; 027–030 and 045 add email claim, return, transition and stale-recovery surfaces. Broadcast policies in 054 are modified by 058 so a claim can return processing rows. Settlement 062 and 066 add state- and retry-target policies. PostgreSQL permissive policies combine with OR, so assess their combined effective scope, not each policy in isolation. Preserve bounded function interfaces, state/lease predicates and result visibility; do not give the worker login direct table access. |
| Role verification | The original `db-verify-roles.js` found protected tables only by `tenant_id`, so removing that column would make its table assertions vacuous. The T011 increment adds an explicit source-baseline inventory, missing-table and RLS checks and effective worker column checks, while retaining tenant-column discovery. T012 must update the inventory and effective privilege checks to the reviewed replacement manifest, including inherited privileges and `PUBLIC`. |

The current local role setup grants the no-login system-function role to the migrator, which uses
`SET ROLE` to create functions; runtime app and worker roles must not acquire that membership. Some
security-definer functions accept tenant IDs or set tenant context internally; replace signatures,
callers, triggers and policies as one coordinated contract. Keep request IDs for audit, actor context
for private operations, and narrowly scoped function-local state such as settlement retry targets
where still needed. Inspect each setter and restoration path, including exceptions and nested calls;
do not substitute caller-controlled custom settings for an authenticated principal. A public request,
worker invocation and authenticated staff/bidder request require distinct authorization paths even
when they use the same database pool.

Before migration implementation, compare a fresh synthetic database's effective catalogs against the
planned policy and grant matrix: `pg_policy`/`pg_policies`, `pg_class` RLS and ownership flags,
`pg_proc` owners, security-definer flags, configuration and execute ACLs, `pg_auth_members`, and
effective schema, table, column and function privileges, including `PUBLIC`. Include triggers,
foreign keys, unique indexes, constraints and function definitions/dependencies, and account for
later `CREATE OR REPLACE`, `ALTER POLICY`, grants and revokes. Compare the catalog to an explicit
expected inventory rather than using source search as proof. Repeat after cutover and after restore;
run negative tests through the actual runtime roles and exercise function and API paths. Missing or
unexpected protected objects or privileges are failures requiring investigation, not automatic grants.

The compatibility inventory must include the migration 055 bid and close wrappers: each enqueues
broadcast rows in the same transaction as the underlying operation, and the inner entry points have
separate execute revocations. Close and bid adapters, broadcast and settlement workers currently
carry tenant IDs in arguments or returned rows; replace both sides of each contract in the same
controlled release, preserving transactional enqueue and retry behavior. Existing proof metadata
contains object keys generated with a tenant prefix. Preserve the actual keys and access to those
objects during a data-preserving upgrade, or separately review and reconcile a verified object move;
dropping a database column does not rename S3 objects. Do not expose object keys or private URLs in
migration logs. The migration chain also includes function-definition rewriting (for example 053),
so fresh-build verification must execute the historical chain rather than assume that creating the
final schema alone proves the runner succeeds.

#### Proposed key and data mapping for implementation review

This inventory describes the intended outcome for a reviewed one-client source dataset. Names and
constraints must be checked against the effective catalog, including all later migrations, before a
migration is authored. A mismatch or duplicate is a stop for that dataset, not an instruction to
repair or delete data automatically.

| Existing data | Proposed target mapping and validation |
| --- | --- |
| `tenants`, `tenant_domains`, `tenant_settlement_defaults` | Preserve the selected company's name, public display name and colors, settlement defaults, revision and attribution in installation configuration. Carry only approved active hostnames to ingress configuration; preserve disabled host status in the owner's migration record rather than enabling it. Resolve suspended/closed status before serving traffic. Keep any historical tenant identifier needed to interpret retained audit or existing dedupe/object keys as historical metadata, not a selector or authorization claim. |
| `users`, `auth_identities`, `staff_memberships`, `bidder_profiles` | Retain IDs and statuses. Preserve identity `(provider, pool, subject)` uniqueness, one staff access record per user and one bidder profile per user. Retain invitation, role and status history; verify profile ownership and active user state. Account for users and identities referenced by retained audit, reviews and invitations even when no longer active. |
| `auctions`, `lots`, `auction_increment_tiers` | Retain IDs, dates, lifecycle and audit fields. Enforce lot-to-auction integrity and unique `(auction_id, lot_number)`; retain tier-to-auction integrity and unique `(auction_id, starts_at_amount)`. Preserve the lot's auction-scoped leader references and closing state. |
| `auction_registrations` | Retain IDs, readiness, terms, counts and decisions. Enforce one `(auction_id, bidder_profile_id)` registration and bind its user to the profile's user; retain an `(auction_id, id)` referenced key where needed for same-auction foreign keys. Reconcile stored winning counts with authoritative lot outcomes under the existing invariant rather than silently recomputing historical facts. |
| `bids`, `bid_attempts`, `bid_idempotency_keys`, `proxy_bid_maximums` | Retain IDs, amounts, decisions, response payloads and expiry. Retain auction/lot/registration relationships and check redundant bidder profile/user against the registration. Preserve uniqueness of `(auction_id, lot_id, auction_registration_id, idempotency_key)` for both accepted bids and retained idempotency claims and `(auction_id, lot_id, auction_registration_id)` for proxy maximums. Preserve prior/resulting leader relationships to that auction and verify replay before and after cutover. Do not collapse historical rejected attempts. |
| `proof_uploads`, `proof_upload_intents`, `deposit_reviews` | Retain IDs, status, object references and review history; preserve unique proof reference and match each row's registration and profile. Bind a completed intent, linked review and supersession to the appropriate registration as well as auction. Check existing records before enforcing stronger constraints; investigate discrepancies with the owner. Preserve private object keys and coordinate outstanding signed uploads/views at cutover. |
| `audit_events`, `email_outbox`, `broadcast_outbox` | Retain event IDs, attribution, request IDs, payloads, timestamps, states and applicable resource relationships. Keep unique non-null dedupe keys and replay compatibility with existing key generation, including tenant-bearing historical keys; nullable keys remain nullable unless deliberately reviewed. Do not rewrite payloads or erase historical context without a preservation decision. Inspect and reconcile pending and processing work before resuming workers. |
| Settlement configuration, invoices, lines, counters and jobs | Although settlement is paused, preserve records, snapshots, approvals, immutability, job lease/state and relationships. Retain unique invoice number, one invoice per registration, line number and lot uniqueness per invoice, and one counter per invoice year. Validate the next counter against issued numbers without reassigning them; reconcile queued invoice mail and retry state. |
| `tenant_test_records`, `schema_migrations` | Replace the tenant-only test fixture with tests of actual target protections; do not treat test data as client data or merge it. Preserve applied migration versions and checksums, including the runner's explicitly enumerated correction handling, and test the existing history before applying appended migrations. |

These mappings require more than removing `tenant_id` from keys. For example, migration 010's
proof-to-registration and proof-to-profile foreign keys independently establish membership in a
tenant, but do not themselves prove that the profile is the registration's profile; migration 041's
proof link is auction-scoped, not registration-scoped. Any stronger target constraint requires a
preflight consistency check and a deliberate disposition for historical exceptions. Similarly,
the old composite primary keys do not establish globally unique IDs across multiple tenants. Check
for duplicates before creating target unique keys even though UUID generation makes collisions
unlikely. No cross-client consolidation is authorized by these checks.

For a synthetic migration rehearsal, capture a pre-cutover manifest containing table counts,
stable identifiers and relationship checks, migration checksums, active grants and function
signatures, plus outbox and job state counts. Compare it to the post-cutover database without
printing personal data, proof keys, sensitive payloads or credentials. Check configured host and
private storage access separately. In addition to negative authorization and integrity tests,
replay retained accepted and rejected bid requests, exercise close and retry behavior, and prove
that a failed migration leaves its transaction and migration metadata unchanged. Restore the backup
to a separate synthetic environment with the compatible code, verify roles, policies and object
references, and record the restore and forward-fix exercise. These are acceptance checks for a
future implementation, not results of this source review.

#### Synthetic catalog observation, 2026-11-25

An isolated PostgreSQL 16 container applied migrations 001–074 and passed the existing role
verification. Catalog inspection found that all 28 public tables were owned by the migrator;
the worker had no effective SELECT, INSERT, UPDATE or DELETE on those tables. The 23 tables with
forced RLS included the tenant-scoped business and test tables; `tenant_domains` had RLS enabled
but not forced, and `users`, `auth_identities`, `tenants` and `schema_migrations` had no RLS.
The only observed membership involving an AuctionPro role was the system-function role granted
to the migrator. These are observations of this fresh legacy schema, not proof that all grants or
operations satisfy the target.

The catalog showed 53 public-schema security-definer functions: 46 owned by the no-login
`auctionpro_system_functions` role and seven by the login-capable `auctionpro_migrator` role,
including `place_bid`, its inner functions and the `close_lot` wrapper. All 53 recorded
`search_path=public, pg_temp`. This ownership does not meet the project's no-login owner rule for
security-definer functions; changing owners requires reviewing the functions' effective privileges,
RLS behavior, call chains and transaction tests, not a mechanical ownership change. The catalog also
showed `PUBLIC` execute on `queue_outbid_email_from_bid()` (a trigger function) and
`auction_increment_for_amount(uuid,numeric,numeric)`, despite revokes appearing in the migration
source. Review why the effective ACL differs and the practical exposure; preserve necessary internal
calls while removing unintended execution. These findings are not evidence of exploitation.

The effective policies confirmed migration 008's tenant-only app rules for profiles and registrations,
and the proof-intent update `WITH CHECK` did not repeat old-row ownership. Existing focused legacy
tests covered bids, outbox, closing and proof, but do not establish the tenant-free replacement.
The exact replacement privileges and the complete policy/function catalog comparison remain open.


#### Function privilege follow-up and replacement design

The same synthetic PostgreSQL 16 catalog shows the migrator and both runtime roles are
`NOINHERIT`, not superusers and do not have `BYPASSRLS`. Effective `EXECUTE` checks, including
`PUBLIC`, show:

| Function | Effective scope and proposed transition |
| --- | --- |
| `resolve_public_tenant_by_host(text)` | App-executable definer lookup returns active tenant/domain and public branding for a supplied host. Replace business selection with trusted ingress host validation and installation public configuration; do not grant a generic tenant or private-data lookup. Verify proxy trust and disabled hosts separately. |
| `place_bid`, `place_bid_without_broadcast`, `place_bid_decide` | Only the outer wrapper is app-executable; the two inner functions are not directly executable by app or worker. The wrapper queues broadcast events in the same transaction as the decision. Replace the complete chain together with a no-login owner and explicit per-function table, sequence, function and RLS privileges. Preserve server-derived bidder identity, decision, locks, idempotency, audit and transactional outbox; do not grant callers inner entry points. |
| `close_lot` | Worker and system-function role can execute the wrapper; app cannot. It locks/reads auction state, calls the separately owned inner close function and queues broadcasts transactionally. Use a no-login owner with only the required rights and compatible RLS policies; retain the narrow worker interface and deny direct worker table and inner-function access. Test nested close paths and atomic rollback. |
| `prevent_invoice_immutable_mutation()`, `prevent_invoice_line_mutation()` | Trigger-only functions reject invoice financial/history changes and line mutation; app and worker have no direct execute. They do not query tables. Prefer invoker-security triggers if verified sufficient, or a narrowly privileged no-login owner; retain the immutable fields, status transitions and trigger attachments when removing tenant fields. Test settlement history and all permitted and rejected transitions even though settlement is paused. |
| `queue_outbid_email_from_bid()` | Owned by the no-login system role but executable by `PUBLIC`, hence app and worker. It is a trigger function using `NEW`, reads prior registration, profile, lot and auction and queues an outbid email. A normal direct SQL call cannot supply trigger context; trigger creation also requires relevant table and schema privileges. This does not make the grant acceptable. Revoke as the actual owner, retain the existing trigger and test notification dedupe, rollback and unauthorized trigger creation. |
| `auction_increment_for_amount(uuid,numeric,numeric)` | `PUBLIC` makes it callable by both runtime roles. It validates inputs and the increment schedule, reads tiers under its definer's RLS context and returns an increment or caller-supplied fallback. Tenant context is a caller-settable setting, so do not treat it as authentication; assess the helper and validator together for disclosure or error side channels. Revoke `PUBLIC` as owner and grant only the reviewed definer roles needing it, including the bid chain and outbid trigger; verify effective nested calls after owner changes. |

A rolled-back catalog experiment established the immediate ACL cause for the increment helper:
`REVOKE` issued as the `NOINHERIT` migrator warned that no privileges could be revoked and app
execution remained; after `SET LOCAL ROLE auctionpro_system_functions`, the owner revoke removed
app execution. Migrations 040 and 048 reset role before their revokes, consistent with the same
problem for both functions; the trigger's cause has not been separately experimentally verified.
Do not edit historical migrations. Append an owner-executed revoke and verify the resulting effective
ACL, including `PUBLIC`, rather than treating a successful migration command as proof.

A no-login owner alone is not sufficient: the migrator owns tables and its functions may rely on
owner-specific privileges or RLS behavior. Inventory each statement, nested callee, trigger and
sequence against effective RLS and grants before selecting narrowly privileged owner roles; do not
transfer table ownership or grant `BYPASSRLS`. Revoke default/public execute at creation as the
actual owner, schema-qualify references and prevent untrusted schema creation on each definer search
path. Check effective schema privileges, overloads and inherited membership. Verify both runtime
roles with negative direct calls, crafted context, missing and malformed context, trigger paths,
transaction rollback, bid concurrency and deadline, close retry and notification deduplication.
Re-run the complete catalog/privilege matrix and role verifier after cutover and restore. These are
proposed controls, not implemented fixes or evidence that the tenant-free design is complete.


#### Effective application grants and target operation contracts

A follow-up catalog read on the same synthetic schema inspected effective table grants and the
application policies. Table-level checks must be supplemented with column grants: the app also has
column-limited `UPDATE` on registrations (including approval, deposit, limit and readiness fields)
and `INSERT` on bids, although it lacks those table-wide privileges. The worker has no table-level
CRUD on the 28 public tables. The following contracts are design requirements for the transition,
not implemented policies. Unmentioned operations default to denial; independently review required
existing callers before removing a grant.

| Surface | Observed app access and policy | Tenant-free replacement contract |
| --- | --- | --- |
| Users, identities, staff access | App can select `users` and `auth_identities`, neither currently protected by RLS; staff membership select is tenant-only. | Limit identity bootstrap to the verified issuer/pool/subject and return only required fields; resolve active user and active installation access with the required role on each private operation. No caller-provided user or role is proof. Avoid recursive policies through a narrowly scoped, reviewed lookup. |
| Auction, lot, increment tiers | App selects and inserts auctions/lots, selects tiers; policies are tenant-only. | Anonymous reads expose only approved public fields on published catalogue resources. Staff draft reads and writes require active access and operation permission, lifecycle and audit checks. Keep mutations behind reviewed transactional interfaces and prevent public reads from exposing draft/private fields. |
| Bidder profile and registration | App selects/inserts both and has the registration column updates above; policy is tenant-only. | Bidder may read and create only their own profile and registration and accept applicable terms on their own registration. Staff reads and decisions require active permission. Bidder must not directly set approval, proof, deposit, block, limits or readiness fields; protect old and new rows and require audited decision paths. Retain identity and auction/profile consistency. |
| Proof intents, uploads, reviews | App has select/insert/update on intents and uploads, select/insert on reviews. Intent update checks old ownership but its new-row policy only checks tenant and actor; upload update checks ownership or active staff on both sides; review access is staff membership based. | Bidder intent creation, read and completion require ownership and unchanged identity/relationship fields; completion must reference a matching upload. Restrict upload changes to permitted state transitions and staff review to the required permission, with audit. Authorize storage operations separately. Test raw app-role updates including forged completion and cross-registration links, not only API paths. |
| Bids, attempts, idempotency, proxy maxima | App selects these under bidder-own or active staff membership policies and has a column-level bid insert. | Bid history is owner-private or permission-scoped staff access. The only accepted-bid write entry point is the reviewed transactional bid function; evaluate removal of direct insert after tracing its actual invoker and triggers, preserving all existing behavior until replacement passes. Verify that no direct insert can forge accepted history or bypass state, audit and outbox. |
| Audit, email outbox | App selects/inserts audit and selects email outbox under tenant-only policies. | Restrict sensitive audit and operational reads by active staff permission and expose only necessary fields. Couple consequential writes to audited transactions; limit audit insertion so request actors cannot spoof attribution. Email queue, delivery and state changes use reviewed narrow functions; do not expose payloads to public or unrelated bidders. |
| Settlement configuration, invoices, invoice lines, jobs | App can select/insert/update configuration, and select invoices, lines and jobs; policies are tenant-only. | Require operation-specific active staff permissions; provide bidder invoice access only through an ownership-checked interface if supported. Keep financial snapshots immutable, state changes audited and jobs behind narrow lease-aware functions. Preserve paused settlement records and tests. |
| Installation defaults, domains, test rows | Defaults have app select/insert/update under tenant-only policy; domains have an app deny policy and no app table grant; the tenant test table grants app CRUD. | Replace defaults with installation configuration and permission-scoped changes; ingress validates trusted hosts independently of business selection. Replace synthetic tenant test rows with tests of real protected resources. Do not broaden domain or configuration access during cutover. |

The effective function bodies identify `place_bid_decide` (migrator-owned definer) as the bid
inserter. `close_lot_without_broadcast` and `recalculate_registration_readiness` are
migrator-owned invoker functions that update registrations, so their effective rights depend on
their caller; ownership transfer or revoking app columns without tracing each call can break a
nested path. API sources also directly insert registrations and update them for terms, proof,
staff decisions and limits. Inventory and replace those callers by operation, not by one blanket
revoke. A first catalog query using `pg_get_functiondef` encountered an aggregate and failed; a
filtered `prokind = 'f'` search of `prosrc` returned these results. Dynamic SQL and indirect
calls still require separate review.

All observed app policies are permissive; applicable policies combine with OR, while grants and
RLS both apply. A policy named `ALL` does not itself grant an operation. Conversely, column grants
can permit an operation without a table-wide grant. Build an explicit catalog-backed matrix of
per-table, per-column, sequence, function and schema privileges and effective policies for every
runtime and definer role, including `PUBLIC` and memberships. Verify each intended caller, function
nested identity and statement under the replacement, including worker claim/return policies and
settlement retry state. The current shared app database role can set custom settings itself: these
settings constrain application-originated operations only when a trusted server authenticates and
sets context transaction-locally; they are not a security boundary against arbitrary SQL as that
role. Review SQL injection prevention, role credential isolation and any stronger database principal
boundary before relying on context. No direct-operation exploit or target policy test is claimed by
this catalog inspection.


#### Worker and context transition contracts

The synthetic catalog confirms worker execution of close, email, broadcast and settlement worker
entry points and no app execution of those entry points. The worker has no table-level CRUD on the
public tables, while `auctionpro_system_functions` has the operation-specific table grants listed
by the catalog. This is not proof of absence of column privileges, indirect execution, or unsafe
behavior. App execution includes `queue_email_outbox(...)`, staff lifecycle and invoice functions;
the generic email queue accepts recipient, template and payload and checks tenant context. Trace
all app callers and require a purpose-specific authorized queue path before removing direct access;
test that arbitrary recipient, payload and notification creation cannot be reached through an
untrusted request. The PUBLIC extension functions in the catalog are distinct from application
security-definer functions and should be inventoried separately, not blanket-revoked without
checking extension dependencies.

| Path | Effective policy and function observations | Replacement and checks |
| --- | --- | --- |
| Close | Worker executes `close_due_lots` and `close_lot`; app cannot execute either. The outer close wrapper runs as the migrator and invokes the invoker-security inner close function, which therefore uses its caller's effective identity. | Preserve a narrow worker-only selector and one-lot transaction contract, decision-time deadline, lock ordering, audit and outboxes. Review the existing batch contract against the separately agreed one-lot design before changing it. Test late bids, concurrent close/bid, retries, independent commits and direct role denials. |

**Source-baseline update:** Migration 075 changes the outer `close_lot` owner from the migrator to
the no-login `auctionpro_system_functions` role and explicitly retains the migrator's prior execute
access. The inner invoker now runs under the system-function role when called by the wrapper.
Synthetic direct and batch closing, role checks and existing rollback tests passed; the known
batch/direct deadlock remains an expected failure. This ownership increment does not complete the
replacement lock protocol or the target privilege review. See the active task record for commands.
| Email | System-role SELECT policies include due pending/retrying, processing rows with a start time, stale rows, operational rows and tenant-context rows. UPDATE policies separately cover claim, stale recovery, processing transitions and invoice-void cancellation. Worker invokes claim, transition, recovery, count and invoice snapshot functions; app cannot execute those worker functions. | Limit returned records to a bounded claim and require the current claim identity for transitions and snapshot access. Preserve retry/backoff, stale recovery, cancellation, dedupe, audit and failure visibility. Verify stale or wrong claims, duplicate workers, rollback and invoice cancellation. Do not infer row privacy from an individual SELECT policy. |
| Broadcast | SELECT policies include due pending **or any processing** rows, operational/stale rows and tenant-context rows; UPDATE policies cover claim, stale recovery and tenant-scoped processing transitions. Worker invokes claim, transition, recovery, counts and purge. | Preserve bounded claim and delivery state, retry and retention with no app access to worker interfaces. The older interface and context handling must be reconciled with the agreed SSE design; verify stale or duplicate completion and disclosure of claim results before replacement. |
| Settlement | SELECT policies include due jobs, all processing jobs, terminal jobs and a retry target; UPDATE covers claim and processing transitions; DELETE covers old terminal jobs. Worker executes claim, assert, complete, retry, fail, recover, process, counts and purge. | Keep token/lease validation, bounded claims, state transitions, immutable invoice generation and audit, including paused historical records. Exercise wrong/expired claims, recovery, retention and retries. Do not allow the request role worker functions or direct table rights. |

**Follow-up on queue and claims.** The effective `queue_email_outbox` body checks a matching
transaction tenant setting and nonempty recipient and template; it does not itself authenticate the
actor or authorize the supplied recipient, template or payload. A source search found no direct
production API invocation; the database callers found in effective function bodies include the close
inner function, outbid trigger, settlement processing and invoice-winner queue. Tests explicitly
exercise app-role queue access. This search cannot exclude dynamic SQL or external clients. Design
the target so only reviewed transactional business paths can enqueue their allowed notification,
and derive recipient, template and payload from authoritative records. Preserve nested definer
access and dedupe, and update tests after caller inventory; do not claim the legacy grant is safe or
revoke it without completing that review.

The existing email and broadcast claim functions return no per-claim token; their examined
completion functions identify the row by tenant and ID and require `processing`, not the specific
claim. If a claim is recovered and subsequently claimed again, an earlier worker can potentially
complete the later claim. This is a source-level race assessment, not an executed reproduction.
Replace these interfaces with a unique claim identity or equivalent fencing validated atomically
on each completion, retry and failure; coordinate the worker adapters, recovery and state migration.
Email delivery is an external side effect: fencing database completion alone cannot prevent a duplicate
message after an uncertain send, so preserve dedupe and explicitly test and document at-least-once
delivery and provider behavior. Bounce and complaint handling needs its own authenticated provider
event contract rather than being treated as a claim completion. For broadcast, reconcile fencing
with the separately reviewed SSE/checkpoint design. Test a paused old worker, recovery, re-claim,
late completion, concurrent claim, rollback and worker restart before relying on the new contract.

The `public` schema denies CREATE to PUBLIC, app and worker in this synthetic database; the
no-login system-functions owner can create there. Worker column-level SELECT, INSERT and UPDATE
checks returned no granted columns on public tables. These observations do not cover other schemas,
sequence privileges, future default grants or all indirect execution.

The effective catalog contains no user-defined sequences or explicit `pg_default_acl` rows in this
synthetic database. All three runtime/system roles have public-schema USAGE, only the no-login
system role has CREATE; this is not a guarantee about another installation or future migrations.
The email and broadcast adapters pass tenant and row IDs to completion calls, so a fenced interface
requires a coordinated database and adapter change. The context-setter inventory includes the close
inner/batch functions, email transition functions, broadcast transitions, settlement process/retry/
recover/fail, invoice void and claimed invoice snapshot. API setters occur in staff context,
bidder profile, public catalogue, staff tenant listing, the tenant test endpoint and the legacy
WebSocket handler. Review dynamically constructed calls and tests as well; this list is based on
literal source/catalog searches and is not a complete dependency graph.

All these policies are permissive. For a given command PostgreSQL ORs applicable `USING`
expressions and separately ORs applicable `WITH CHECK` expressions: an old row selected by one
policy can satisfy a new-row check from another. Consequently state-pair, token and target
restrictions must be enforced in reviewed function statements or a redesigned policy boundary;
policy labels do not establish paired transitions. Test the actual effective roles and direct and
nested calls, including unexpected old/new combinations. A shared no-login definer role with
multiple policies can have the union of their privileges; consider distinct narrowly privileged
no-login owners where that materially enforces separation, without granting runtime membership.

Current API transaction setup uses transaction-local tenant, actor and request settings. Public
reads use actor `system`; this must become a publication-limited path, not private-data authority.
For authenticated requests the server verifies identity and supplies actor/user and request context
inside a transaction; database checks resolve active user, staff permissions or resource ownership.
Bidder, staff, public and worker entry points must be distinguishable without trusting a client
claim or a mutable custom setting as independent identity proof. Worker functions set transaction-local
worker and request context; some broadcast transition functions set values without restoring the
previous values in the function body. Settlement retry and recovery save and restore selected
settings on the normal path. Before replacing context, inspect nested calls and exceptions and test
commit, rollback, caught exceptions, same-transaction follow-on operations and pooled connection
reuse. Preserve request correlation and safe audit attribution; eliminate tenant settings only after
all callers, triggers, policies and results are switched together. A claim token or job ID must be
validated against its stored row, not trusted because it was placed in a setting.


#### Trigger and function dependency findings

The synthetic catalog lists twelve non-internal trigger attachments. Their transitions must be
reviewed together with the affected schema, rather than recreated solely by table name:

| Triggered surface | Existing effect to preserve or deliberately replace | Required verification |
| --- | --- | --- |
| Auction settlement configuration | Enforces configuration lifecycle. | Draft editing, publication freeze, revision and unauthorized mutation. |
| Auctions and lots | Update edit versions; auction close enqueues settlement; lot schedule enforces global trailing close. | Conflict detection, transaction rollback, one settlement enqueue, schedule and close behavior. |
| Bids | Enqueues the outbid email on the qualifying leader change. | Accepted versus rejected bids, self-raise, dedupe and rollback. |
| Broadcast and email outboxes | Audit state transitions; email insertion links an invoice from payload. | Correct attribution and linkage, no sensitive audit payload, transition and rollback behavior. |
| Invoices and lines | Reject financial/history mutation and line mutation. | Allowed status changes and forbidden content, deletion and line changes. |
| Proof intents | Prevents changes to specified intent identity fields. | Old and new ownership, immutable fields and registration-matching completion link. |

A literal `EXECUTE ` search found no match in effective public function bodies. Historical
migrations 048 and 050–053 and 056 rewrite definitions dynamically, however; this limited search
neither proves all dynamic or indirect dependencies absent nor replaces executing the full historical
chain. The catalog also shows many composite foreign keys (for example seven each on lots and bids,
and five on registrations), so preserve and test their individual relationship semantics before
dropping tenant-bearing constraints. Inspect expression indexes, deferred/nullable constraints,
triggers and conflict targets alongside function bodies and API callers. No trigger behavior or
replacement constraint was exercised by this catalog inventory.

#### Relationship and caller review, 2026-11-25

This is a source-level review of the named migrations, not a complete effective-catalog inventory.
For each relationship, compare the final catalog definition, validation state, delete/update action,
nullability and dependent indexes with the intended replacement before authoring a migration.

| Source relationship | Meaning to preserve and specific gap to check |
| --- | --- |
| Lots → auction (005); lot current/final registration → same auction, current/final profile → profile (008) | Retain auction-scoped registration references. The independent profile references do not prove the profile belongs to the associated registration. Check leader and winner pairs, including legitimately null values and lifecycle states, before deciding how to enforce consistency. |
| Registration → auction and profile; registration → user (008) | Both referenced records must exist, but the separate keys do not establish that the registration user owns that profile. Preflight this equality and enforce the reviewed identity relationship. |
| Bids → lot and registration in auction; previous/resulting leader → registration in auction; bid → profile and user (015) | Preserve each auction relationship and optional previous leader. Independent profile/user references do not tie the submitting identity to its registration. Test cross-auction and mismatched-identity writes; retain historical leader semantics. |
| Attempts → lot and optionally registration/profile/user (015) | Failed attempts can lack an identity or registration. Preserve legitimate partial evidence; validate consistency when related identifiers are present without requiring every rejected attempt to resolve a bidder. |
| Idempotency → lot and registration in auction, bid and attempt by tenant and ID (015) | Existing bid/attempt links do not themselves bind the linked row to the same lot and registration. Check linked result, key and identity consistency before selecting a constraint or transactional enforcement; preserve valid nullable links and replay payloads. |
| Proxy maximum → auction, lot, registration, profile and user (038) | Preserve lot/registration uniqueness and same-auction links; independently validate profile/user match registration and preserve the priority index and conflict target. |
| Proof upload, intent and review → registration in auction and separate profile; supersession, intent completion and review → proof in auction (010, 041) | Same auction is weaker than same registration/profile. Check each linked proof and supersession against the registration, including pending and expired intents, before enforcing stronger relationships. Preserve legitimate null links and the completion-state check. |
| Email outbox → auction, lot, profile and registration (022); broadcast → auction and lot (054); audit → auction and lot (005) | Retain permitted nullable references and same-auction lot links. For email check whether independently referenced registration and profile describe the same recipient when present; do not infer that arbitrary historical payloads are safe to rewrite. Audit may legitimately omit resource identifiers. |
| Invoice → auction and registration; line → invoice and lot in auction; email → invoice by tenant and ID (061) | Same-auction line links do not prove that the lot belongs to the invoice's winner; check against retained outcomes and settlement rules before stronger enforcement. Check email/invoice and auction consistency when linked. Preserve financial snapshots, per-invoice line/lot uniqueness and counter continuity. |
| Settlement configuration, job and increment tier → auction (047, 060, 062) | Preserve their auction references and respective unique keys, including the settlement job enqueue conflict target; preserve lifecycle and terminal records. |

PostgreSQL's default `MATCH SIMPLE` permits a composite foreign key to be skipped when any
component is null; a new composite key, `MATCH FULL`, or `NOT NULL` can change valid historical
cases. Test null and partial-null cases per relationship and inspect effective catalog flags rather
than assuming every source definition survived unchanged. Preflight discrepancies are stops for
the affected dataset, not permission to silently repair history. Inventory all remaining constraints,
expression/partial indexes, conflict targets, triggers and dynamic SQL on the actual source version;
verify uniqueness and lookup/claim performance after removing the tenant prefix.

The following caller chains add concrete dependencies to the earlier function inventory:

| Entry and chain | Privilege and behavior to verify |
| --- | --- |
| API `bid-placement.ts` → `place_bid` → `place_bid_without_broadcast` → `place_bid_decide` → readiness and increment helpers; bid insert → outbid trigger → increment and email queue | Record effective user and RLS at every definer/invoker transition; app gets only the reviewed outer entry, each nested owner needs precisely its required execute/table rights, and audit, email and broadcast must roll back with the bid. Migration 048 rewrites both decision and trigger helper calls. |
| Worker → `close_lot` → `close_lot_without_broadcast` → readiness and email queue, plus broadcast enqueue | Reassigning wrapper ownership changes the invoker inner function's rights. Verify worker denial on inner functions and tables, nested owner rights, transactional outcomes and independent lot commits. |
| Staff registration decision and limit APIs → `recalculate_registration_readiness` | This is also directly app-executable, not just an internal bid/close helper. Trace its row updates and all authorized staff paths before restricting it; deny arbitrary bidder or unrelated-registration recalculation and preserve the enclosing transaction and audit. |
| Staff invoice API → `approve_invoice` / `approve_invoices_for_auction` → `queue_invoice_winner_email` → generic email queue; `void_invoice` → cancellation | Preserve permission checks and atomic invoice/outbox behavior while narrowing generic enqueue. Settlement processing also calls the generic queue (069); test worker and staff paths, dedupe and void races, including nested execute rights. |

These named chains do not prove absence of other callers: enumerate runtime SQL, triggers, extension
and dynamic calls, external clients and tests; compare effective function signatures, ownership,
membership and `has_function_privilege` for PUBLIC, app, worker and each definer owner. Exercise
actual nested execution, not only ACL inspection. Treat direct shared-role SQL and forged custom
settings as within the verification threat model; no setting authenticates its own value.

#### Implementation verification plan

These are future gates, not results. Record migration and application versions, exact fixtures,
commands, role, expected and observed results, failures and redacted evidence for each run. A missing
test or unexamined effective grant is a gap, not a pass.

1. **Inventory and verifier.** On a fresh PostgreSQL 16 synthetic installation and each supported
   source version, snapshot `pg_constraint`, `pg_index`, `pg_trigger`, `pg_proc`, `pg_policy`,
   table and column ACLs, schema and sequence ACLs, default ACLs and role memberships. Include
   referenced column order, expressions, validation/deferral and function owner/security/search
   path. Compare against an explicit expected object and permission manifest. Seed a deliberately
   missing object, unintended PUBLIC/column grant and login-capable definer owner in disposable
   negative fixtures; the replacement verifier must fail for each and must not discover protected
   objects solely by `tenant_id`.
2. **Identity and transaction context.** With distinct synthetic users, active/revoked staff roles
   and bidder profiles, test public, bidder, staff and worker operations separately. Deny absent,
   malformed and wrong-actor context, forged identity at the authenticated request boundary,
   inactive users and insufficient/revoked permission;
   test another bidder's registration and proof. Verify trusted server identity mapping and credential
   isolation, and separately show the limits of an arbitrary SQL client using the shared role.
   On a reused physical connection test commit, rollback, an exception caught by an outer transaction,
   nested worker calls and a second transaction: no prior actor, user, request or worker context may
   confer authority or wrong audit attribution. Check old/new row ownership on updates.
3. **Relationship and privileges.** For every row in the relationship review create valid, wrong
   auction, wrong registration/profile/user, missing target and relevant nullable fixtures; assert
   the intended database constraint or transaction rejects inconsistent writes and accepts legitimate
   historical cases. Test app/worker/PUBLIC direct table, column and function access, including
   generic enqueue, inner bid/close functions and trigger creation; test intended nested chains as
   their real roles. Confirm each no-login owner, safe search path and no runtime role membership.
4. **Critical transactions and workers.** Run accepted/rejected bid, different-amount idempotency
   replay, concurrent same-lot and same-bidder limit tests, deadline/soft-close races and close retry;
   inspect persisted state, audit and outboxes after commit and injected rollback. Exercise proof
   ownership, completion and review, settlement immutability and invoice queue/void. Pause an old
   claim, recover and re-claim, then prove its late completion fails; exercise retries, restarts,
   bounded claims and at-least-once external delivery separately for email and broadcast.
5. **Migration and recovery.** Run the complete historical chain plus appended migrations and a
   new single-installation seed; compare a redacted pre/post manifest, replay retained requests and
   dedupe keys, verify proof-object access and inject a migration failure to check transaction and
   metadata rollback. Restore a pre-cutover synthetic backup with matching old code and roles; run
   authorization and critical transaction checks. Separately rehearse the selected forward fix after
   simulated post-cutover writes and external effects. Record unreconciled discrepancies and signed
   access/worker disposition before release. Existing databases and deployed AWS are outside this
   review's authorization.

Completion requires the remaining catalog and indirect-caller inventory and a concrete mapping of
each operation to its intended entry point, principal, effective owner, privileges, row checks and
test. Select exact replacement policies and context mechanism after these checks; the contracts above
are not implemented controls, and a synthetic cutover/restore has not been rehearsed.

#### Effective catalog and context follow-up, 2026-11-25

The previously authorized disposable PostgreSQL 16 container was running; read-only catalog
queries used its local administrator after the sandbox denied Docker socket access. Its public
schema has 84 foreign keys: all validated, none deferrable, all `MATCH SIMPLE`, and all use
`NO ACTION` on update and delete. The effective definitions corroborate the specific source
relationships above, including the tenant-and-ID-only bid/attempt and invoice links. This is an
inventory of the synthetic 001–074 schema, not a check of historical row consistency or of another
installation. Nine partial indexes cover optional leader, attempt, proof and invoice references,
open lots, and worker claim, processing and retention paths. Their predicates and access paths must
be preserved or intentionally redesigned and tested, not dropped with tenant-prefixed keys.

The catalog lists 59 non-extension public functions. Effective execution, including PUBLIC,
confirms app access to `recalculate_registration_readiness`,
`validate_auction_increment_schedule`, `settlement_configuration_readiness`, publication,
lot/draft lifecycle and invoice approval/void entry points; worker access to close, email,
broadcast and settlement operations; and the previously recorded two PUBLIC-executable definer
functions. Both runtime roles also have effective execution of the invoker trigger function
`refresh_edit_version()`; app can execute the settlement configuration lifecycle trigger function.
Trigger functions require trigger context, and this observation alone does not establish a direct
call exploit. Inspect actual owners and creation grants before changing these ACLs, and test the
attached triggers after doing so. The system-functions role can execute internal entries such as
`queue_broadcast_outbox` and `queue_invoice_winner_email`; runtime denial does not prove a nested
chain has the rights it needs after an owner change.

Two worker-executable invoice snapshot interfaces coexist: the current email adapter calls
`load_claimed_invoice_email_snapshot(outbox_id)`, while the older
`load_invoice_email_snapshot(tenant_id, invoice_id)` compatibility wrapper searches for a
processing winner-email row and calls the newer function (070). Neither signature supplies a
claim token. Thus a fencing design must cover **both** interfaces and their permitted callers;
keeping the wrapper callable without equivalent fencing would leave a path around the new contract.
Retire it only after checking old deployed adapters and coordinating the release, or provide a
reviewed fenced compatibility mechanism. The snapshot setter also changes tenant context within
the transaction; test follow-on work and exception paths. The existing settlement
`assert_claimed_settlement_job` checks token, processing status and lease while locking the row;
worker-executable completion calls it. Verify the effective replacement chain, especially expiry
and recovery, rather than assuming its design is equivalent to the unfenced email interface.

`settlement_configuration_readiness` is app-executable and its definition checks tenant context,
then returns configuration readiness and missing fields; it does not independently establish staff
authorization. The staff configuration service calls it, and publication calls it within its own
chain. Require staff permission for the direct request path and explicitly grant any internal
publication owner the needed nested access. Test bidder/public direct calls, missing and revoked
staff, and an authorized publication. Likewise, the app-executable invoker readiness recalculation
is called by staff decision and limit services as well as bid/close chains. A replacement must
protect the entry and preserve every legitimate caller under its effective execution identity.
These are source and privilege observations, not a demonstrated unauthorized request.

The proposed context contract has two separate boundaries. At ingress, the trusted server verifies
identity and sets transaction-local actor, user and request values from that verified identity;
clients do not choose them. Database entry points resolve current active user, staff permission or
bidder ownership from records, limit public reads to published data, and use a distinct worker-only
interface with stored claim validation. Reset transaction context through commit or rollback and
verify nested calls and same-connection reuse. A custom setting remains writable by an arbitrary SQL
client with the shared app credential, so RLS based on it **cannot** independently reject an
attacker who forges another valid actor and user. Tests must demonstrate that limitation separately
from rejected forged HTTP claims; credential isolation and SQL-injection prevention are necessary
assumptions unless a stronger principal mechanism is adopted. No replacement mechanism has yet
been demonstrated or approved as a defense against arbitrary SQL under the shared role.

#### Operation-level access mapping for implementation

The following source observations identify the current API checks to carry into detailed design;
they do not establish that a database policy independently enforces each role, or approve every
existing route as a target policy. All staff entries also require a verified identity, active user
and active installation-wide access. Abbreviations: O = account owner, M = auction manager,
F = finance staff, S = support operator.

| Operation | Current source boundary | Replacement verification |
| --- | --- | --- |
| Create draft auction; publish/open auction and publish lot | O/M route or lifecycle check; lifecycle database functions also check staff role. Draft creation's O/M rule was separately approved and locally tested. | Retain O/M, state and audit checks at the applicable transaction boundary; test all four roles, revoked users, direct function calls, races and rollback. |
| Draft auction/lot edit and lot creation | Draft edit calls `edit_staff_draft`; lot creation calls `lock_staff_draft_auction_for_lot_creation`. Review migrations 071–074 and the API together for current checks. | Carry the approved O/M draft-only policy, version/parent locks and audit together; test direct entry calls and publication contention. Do not infer access from an old route or UI control. |
| Proof list, detail, signed view and deposit review | `staff-proof-review.ts` checks O/M/F, including the shared detail lookup used for view URLs. | Test each operation for all roles, inactive/revoked access, cross-registration links, signed URL expiry and required view/review audit; never expose object keys or URL in logs. |
| Registration decision and winning-lot limit | O/M/F service checks; both call the app-executable readiness recalculation helper. | Restrict decisions and limit fields to authorized staff, preserve decision plus readiness/audit in one transaction, and deny direct helper use that changes another registration outside a permitted operation. Test O/M/F and denied S. |
| Settlement defaults and auction configuration | O/M/F can read; only O can change defaults; O/M can change auction configuration. | Test each read/write role separately, frozen configuration and revisions, publication readiness and audit. The database readiness helper needs the separate caller restriction described above. |
| Invoice reads and approval/void | O/M/F service checks for reads and mutations; approval/void use database functions. | Preserve financial snapshots, state checks, audit and atomic email queue/cancellation; deny S and direct unauthorized function calls. Settlement remains paused. |
| Bid attempts, auction dashboard and email failure oversight | O/M/S service checks for the respective attempt, dashboard and outbox operations. | Preserve bounded, appropriately redacted views; deny F unless a reviewed policy changes it. Worker claims and payload access are separate privileges. |
| Audit-event list | All four staff roles pass the current service role check. | Preserve safe redaction and role-appropriate fields; review actual event payload exposure rather than equating list permission with unrestricted private data. |
| CSV exports | O/M service check. | Preserve scoped rows, safe fields, authorization and export audit; test F/S denial and rollback. |
| Staff auction/lot and registration-readiness reads | Some current services rely on active tenant membership rather than a separate role check. | Inventory each route and returned field, particularly bidder readiness and private data; decide explicit read permission before replacing tenant-only RLS. Existing membership-only behavior is an observation, not a blanket authorization for all target data. |
| Public catalogue | Public routes set `system` actor context and query catalogue records. | Use a publication-limited read boundary and validate the trusted host independently; `system` must not imply staff, bidder or worker access. Test draft and private-data denial. |
| Bidder profile, registration, terms, proof and bidding | Authenticated bidder routes use a server-derived user and transaction context; proof and bid paths add resource-specific checks. | Bind each operation to that user's active profile and registration; test another bidder, mismatched auction/registration, stale terms, proof ownership and direct SQL allowed by the actual replacement policy. Accepted bids remain inside the database transaction. |
| Close, email, broadcast and settlement workers | Worker executes narrow entry functions; function owners have separate table privileges. | No worker direct table access; test each function's row scope and nested grants, claim fencing, retry, audit and transaction rollback. Provider bounce/complaint events require their own authenticated source and idempotency contract. |

For implementation, construct a test table from these operations with one allowed and one denied
case for every listed role, plus missing/inactive/revoked users. Assert denied mutations leave the
business row, audit and outbox unchanged. Where API and database both enforce a boundary, exercise
both; where the shared-role context is forgeable, test trusted request identity separately from
database row scoping and document that credential compromise remains outside that latter guarantee.
Test public and worker callers against staff/bidder entry points. The remaining route-by-route review
must account for dynamically built SQL, direct clients, stream and storage access, effective grants,
definer owners and permissive policy combinations before declaring the matrix complete.

#### Staff read-path review and proposed permissions

Source tracing of the current staff routes and services narrows the membership-only read gap in the
operation table. These observations concern application and migration source; effective RLS can
filter rows, and no cross-role request was executed in this review.

| Read path | Current returned data and checks | Proposed target and required checks |
| --- | --- | --- |
| Auction list/detail and lot list | After active tenant membership, services return draft and published auction/lot descriptions, schedules, amounts, status and edit versions; no additional service role check was found. | Give active O/M/F/S staff a read-only preparation view, preserving their current access; never expose drafts through the public view. All mutations retain their narrower checks. Verify inactive and revoked access, public draft denial and no private registration data in these responses. |
| Auction summary | Membership-only service returns live bid/close information and final winner registration and profile IDs as well as sale amounts. | Keep an operational summary for active staff, but treat winner identifiers as private outcome data: return them only to staff with a reviewed outcome-detail permission. Preserve finalizing and overdue signals in the non-private view. Test that identifiers do not leak through alternate JSON fields, direct table access or caches. Exact role assignment and any client impact need review. |
| Registration readiness list/detail | Membership-only service returns bidder name/email, deposit amount and currency, latest proof filename/type/size/status, manual block reason, staff notes and review details, as well as readiness and limits. Migration 010's staff proof/review SELECT policies check active membership, not a specific role. | Design full review detail for O/M/F, consistent with the existing proof and registration decision checks. For S, use a separate minimal operational projection only if needed for the existing dashboard; do not return proof metadata, deposit amounts, staff notes or private review reasons through it. Verify O/M/F allowed, S denied full detail, absent/revoked users denied, and bidder/public denied all staff projections. Test API responses and actual database policies/views separately, including all joins and direct app-role reads. |
| Dashboard summary | O/M/S service role check. Its operational queues nevertheless include bidder name/email, readiness blockers and manual block reason; recent bids and rejections include bidder labels. | Preserve the operational function while defining a bounded support projection with only fields needed for triage. Compare it with the full readiness projection and audit/outbox screens so a role denied a sensitive field cannot retrieve the same field through another route. O/M retain their reviewed access; F remains denied this dashboard under the current service rule unless separately changed. |

The proposed split is a design choice to implement and test, not an existing protection or an
approval to expose a new route. Before selecting exact projections and winner-detail roles, trace the
staff UI's consumers and current authorized use; document any compatibility changes. Because
row-level policies do not hide individual columns by themselves, use reviewed column privileges,
views or narrow functions as appropriate, and confirm their owner and RLS behavior. Do not add a
restrictive-looking policy beside a permissive policy and assume it narrows access. Test missing,
inactive and revoked users and all four roles against each endpoint and the underlying effective
database access; compare serialized fields, query alternatives and same-connection context reuse.

The existing `apps/staff-web/src/index.ts` calls all three summary/readiness paths and renders
winner IDs, manual block reasons and staff notes. Its response validators expect the relevant
properties, including nullable winner and readiness fields; simply omitting those properties can
make the client reject the response. Coordinate any split or redaction with the staff UI and tests,
make a withheld value distinguishable from an actual absent value where that distinction matters,
and verify role changes on refresh and while a view is open. Source inspection alone does not show
which fields each role needs in practice; the final field/role contract remains open.

Further UI tracing shows that the dashboard queues link to full readiness detail and proof review
and render bidder email, blockers and manual-block reason. The readiness list and detail render
deposit amount and staff notes; the auction summary renders winner identifiers. Any reduced
projection must update these links and renderers as well as their validators, rather than relying
on a later detail request to protect data already returned in a dashboard response.

The current auction and dashboard summary loaders treat **any** subsequent error as a retry when a
prior summary exists. The retry state retains that summary and the renderer displays it as stale;
source inspection therefore indicates a 401/403 following a successful load can leave previously
authorized data visible. This is not a reproduced browser result, and revocation cannot erase data
already received by a browser. The replacement must nevertheless clear protected in-memory view
state upon a recognized authorization failure, sign-out, identity change or scope change, and ignore
late responses from the previous identity or scope. Keep transient connectivity failures distinct:
show a stale state only where the current authorization and product policy allow it. Do not introduce
periodic client polling as a replacement for the agreed SSE design.

For Task 4, implement and test these dependencies in order while the legacy database controls stay
effective:

1. Define response shapes and permissions for full readiness detail, support operations and winner
   detail, including explicit unavailable/withheld representations; decide the roles and fields using
   the existing needs above. Update the staff UI contracts and navigation with the same release, so
   denial never appears as an empty or absent bidder/winner.
2. Add server-derived identity and active installation access checks on each protected request,
   then operation-specific authorization and scoped database access. Ensure new policies are not
   made ineffective by old permissive policies; isolate the paths until effective checks pass.
3. Verify each allowed and denied role against endpoint and database paths, including proof links,
   registration ownership, direct helper calls and audited state changes. Test identical sensitive
   fields across readiness, dashboard, summary and exports, and confirm denied actions leave state
   and audit/outbox unchanged.
4. In the actual staff application, load an authorized view, revoke access, return 401/403, and
   assert the old fields and actions disappear; repeat for identity or auction change and an
   out-of-order earlier response. Verify permitted network-failure recovery separately, along with
   support-user navigation and a full-detail user. Capture these as future acceptance evidence, not
   results of this review.

#### Identity mapping and revocation timing

The existing staff and bidder identity resolvers look up the verified subject using the configured
pool and provider, then check `identity_kind` and active `users.status`. Staff accepts `staff` or
`platform_admin` identity kinds, but the ordinary staff context still requires an active membership;
the identity kind alone does not grant a staff role. Bidder accepts only the `bidder` kind. The
schema has one case-insensitive `users.email`, while identities are unique by provider, pool and
subject; a user can have more than one identity. Neither an email match nor a token role claim is
an authorization or safe identity-merge rule.

For the reviewed single-client dataset, retain each user and identity ID, provider/pool/subject,
identity kind and status; map the one selected tenant's staff membership and bidder profile to
installation-wide records without changing their user links, roles, status or timestamps. Retain
invitations and attribution, including disabled and removed memberships. Preserve the existing
user email uniqueness and identity uniqueness unless separately reviewed; do not create a new user
or merge identities by email during the transition. Check duplicate target IDs and target
one-per-user staff/profile keys before adding constraints. Multiple tenant memberships or profiles
for the same user require a dataset-specific disposition, not an automatic choice or merge. A user
with both staff and bidder identities retains both, with each flow requiring its own verified pool,
kind and applicable access checks. A `platform_admin` identity must not acquire client staff access
without an explicit active staff record and required permission. Preserve referenced inactive users
for audit and historical records.

The routes examined resolve staff or bidder identity before the business transaction starts. At
the original review, the staff context function checked the already-returned user status and then
read membership in the transaction; several bidder routes similarly resolve user first, then set
bidder context. A user
could therefore be suspended between the initial read and a later operation unless that operation
performs an effective fresh check. The bid decision function in migration 039 does read user and
bidder profile status again, but does so before later advisory and row locks; dynamic historical
rewrites and the final effective function must be examined before concluding what happens if a bid
waits while status changes. Those were source-level observations; later synthetic barrier results
are recorded below.

**Staff context increment, 2026-11-26.** Staff context now re-reads the user's active status with
the tenant and membership lookup inside the transaction. A synthetic test resolves an active user,
commits suspension, then verifies that the stale identity object is denied; all seven context tests,
the staff audit API suite and API typecheck passed. This closes that particular pre-transaction
staleness window but does not lock or serialize the check against a suspension that occurs afterward;
the shared transaction protocol and its barrier tests remain necessary.

The target contract must establish a decision point for revocation and concurrent work. For each
mutating operation, check the active user and applicable membership/profile and role inside the
transaction at a point coordinated with the business decision; use an appropriate lock or other
reviewed serialization with the status-change path if a revocation that commits first must prevent
the operation. A revocation that waits behind an already-authorized transaction cannot retroactively
undo it. Read-only requests must check current access on each request; explicitly define the behavior
for an already-running read. Do not add locks mechanically to the bid path: reconcile their ordering
with registration, lot and advisory locks and the existing deadline/decision-time review to avoid
deadlock or stale eligibility. Proof URLs already issued have their own expiry and storage boundary;
database revocation alone cannot retract a URL already delivered.

Use two database connections and barriers in synthetic tests: pause after initial identity lookup,
commit user suspension or staff disable/role change on the other connection, then resume the request
and assert the chosen rule and unchanged state on denial. Repeat with the action holding its decision
lock first and verify the revocation waits or follows the specified ordering. Cover registration,
terms, proof intent/completion, staff decision and publication; separately test a bid waiting for its
existing locks across suspension, deadline and retry, plus a revoked read and pooled connection reuse.
Verify audit actor, outcome and outbox atomicity. Review signed-upload and signed-view behavior
across revocation and expiry without disclosing object keys or URLs. These are implementation tests,
not completed results.

#### Cutover and recovery execution design

The following gates define the intended execution order for a future implementation. They do not
permit conversion of an existing database. Each appended migration is atomic on its own; the whole
release is not atomic. Keep incompatible code and workers stopped during the cutover.

1. **Preflight.** Identify source version and one authorized installation, data owner and retention
   disposition; inventory external proof objects, unexpired signed access, open claims and jobs,
   notification delivery and host configuration. Reject ambiguous or multi-client data and key or
   relationship conflicts. Capture migration checksums and redacted reconciliation manifest. Prove
   the backup, required roles and WAL can be restored with the matching old application.
2. **Prepare and verify.** On a disposable synthetic copy, append replacement constraints and
   authorization interfaces while old controls remain effective. Where both old and new permissive
   policies would OR together, use separate roles or another reviewed isolation boundary; adding a
   stronger policy beside an old one is not a strengthening. Build the no-login owner and explicit
   ACL matrix, update the verifier to detect missing objects and unsafe ownership/grants, and test
   both authorized and denied direct and nested paths before depending on it.
3. **Quiesce and snapshot.** Stop ingress writes, background workers and scheduled invocations;
   drain or explicitly reconcile in-flight transactions and signed uploads. Take the reviewed
   PostgreSQL-consistent backup and record pending, processing and externally delivered work. Do not
   reset claims blindly or erase proof object keys. Preserve the old application artifact and
   configuration for recovery.
4. **Cut over under maintenance.** Apply the tested append-only chain in recorded order, validating
   every transaction and checksum; switch schema, function signatures, policies, grants, code and
   worker adapters as one coordinated release. Preserve resource IDs, history, dedupe keys and
   counters; validate new constraints against the preflight manifest. Run reconciliation and
   negative role checks before enabling traffic. Do not run old workers against new contracts.
5. **Resume and observe.** Release bounded workers and traffic only after reconciliation, storage,
   authorization, bid/close, outbox and operational checks pass. Monitor failures and backlog and
   retain evidence. A write or external delivery after cutover changes rollback consequences.
6. **Recovery decision.** Before cutover specify a point of no return and decision owner. If no
   post-cutover writes or external effects must survive, restore the proven pre-cutover database,
   compatible application, roles and configuration, then reconcile external storage and messages.
   Otherwise stop traffic, preserve the new state and use a tested forward fix or an explicitly
   owner-approved reconciliation plan; database restore cannot reverse delivered messages or object
   changes. Rehearse both the selected recovery procedure and verification on an isolated synthetic
   copy. No recovery method is yet demonstrated for a real environment.

Fresh installations run the full historical chain, appended migrations and a single-installation
synthetic seed; this is a fresh build, not proof of every upgrade. Rehearse the actual starting
version separately for every preserved installation. Post-cutover test gates cover connection reuse,
revocation, bidder ownership, private proof, direct grants, idempotent bids, concurrent bid/close,
claim fencing, audit and notification replay. User-operated deployed AWS verification and separate
production and real-data decisions remain mandatory.

#### Route and indirect-entry completion ledger

The following groups cover the route declarations in `apps/api/src/routes` as of this review.
They supplement, rather than replace, the field and role decisions above. `app` means the trusted
API database role, not an authenticated end user. Direct table and helper access must be denied
unless explicitly required by the final privilege manifest; all proposed definer owners are
no-login, non-bypass roles with only the rights their entry needs. Owner names and exact SQL
signatures are implementation artifacts and must be checked against the effective catalog.

| Entry group and indirect dependency | Intended principal and boundary | Required evidence |
| --- | --- | --- |
| Public installation details, auction/lot list and detail; bidder lot state | Anonymous or authenticated request through app; publication-scoped projections only, with bid state limited to published resources. Host validation does not choose a dataset. | Draft, private fields and unrelated resources denied through routes and underlying access; state/deadline agrees with database snapshot. |
| Staff me, tenant list and access-check | Verified staff identity; replace tenant selection with installation access lookup, preserving inactive-user denial. No user-supplied role. | Wrong pool/kind, disabled user/access and stale selection fail; no identity enumeration. |
| Auction and lot list/detail, summary, dashboard, readiness, audit, attempts and email failures | Active staff through role-specific projections described above; no raw private-table grant as a substitute for field filtering. | Each endpoint and alternate join tested for every role and revoked access; cross-projection sensitive-field leakage and UI stale-state checks. |
| Draft create/edit, lot create and bulk import; publish/open | O/M operation-specific transaction, lifecycle locks and audit; draft edit and lot creation invoke their respective database entry points; publication also invokes increment and settlement readiness checks. | Direct entry denial, nested owner rights, competing edits/publication and rollback including bulk import; validate all imported rows and audit. |
| Bidder profile create/read; registration create/read, terms and readiness | Verified active bidder and owned profile/registration for the selected auction; transaction checks current status and relationship. | Other user, mismatched auction/profile, inactive status and repeated terms/registration; audit and transaction rollback. |
| Bidder proof intent and completion; staff proof list/detail, view URL and review | Owner for bidder actions; O/M/F for staff review, with matching registration, profile and upload relationships. Object-store authorization and expiry remain separate. | Forged completion and old/new ownership, cross-registration access, audit, revocation and issued URL expiry. |
| Staff registration decision and limit | O/M/F; decision/limit, readiness recalculation and audit form one transaction. Readiness helper is internal to authorized operations, bid and close, not a general app mutation interface. | Direct helper denial, nested calls, contention, rollback and every role. |
| Bid placement | Bidder app entry only; transactional `place_bid` chain, readiness/increment helpers, trigger and bounded email/broadcast enqueue under their respective narrow owners. | Direct inner/helper/insert denial; actual nested execution, concurrency, idempotency, deadline, audit/outbox and rollback. |
| Settlement defaults/configuration, invoice list/detail/preview and approve/approve-all/void | Existing role split above; approval and void invoke invoice and queue/cancellation chains. Settlement worker processing is a separate worker entry. | Direct readiness and queue denial, nested publication and invoice execution, snapshot immutability, fencing and void/queue race. |
| Exports | O/M scoped read with export audit in the authorized operation. | Denied role and private-field leakage, audit failure and transaction outcome. |
| Close, email, broadcast and settlement adapters | Worker role executes only its bounded entry points; nested invoker functions run under their actual caller's effective identity. Claims require the current token and lease where applicable. | Worker direct table and inner-function denial; nested rights, duplicate/stale claim, retries, recovery and rollback. Include both invoice snapshot signatures until the old one is retired or fenced. |
| Health and debug routes; legacy WebSocket tickets and handler | Health exposes no private data. Debug routes retain their existing deployment gating until separately removed or replaced; legacy stream interfaces do not authorize the target SSE protocol. | Verify disabled production exposure and no tenant debug bypass; review every stream subscription and revocation path before replacement. |

This ledger identifies route families and known nested paths; it is not proof that external SQL
clients, dynamic SQL, triggers, scripts or historical migration rewrites have no other callers.
Before a grant is removed, search those surfaces and compare each effective signature and its callers
against the manifest on the supported source version. Any unclassified caller blocks removal of that
grant, not the independent design work.

**T003 source inventory increment, 2026-11-26 (agent review).** The ledger above gives the intended
principal and boundary by route family. The [application grant table](#effective-application-grants-and-target-operation-contracts)
and [worker table](#worker-and-context-transition-contracts) give observed source privileges and
policies by data surface; the [catalog](../evidence/2026-11-25-tenant-transition-source-catalog.json)
provides signature-level owners, ACLs, named-role execution rights, policy definitions and lexical
caller candidates. These are historical observations, not an independently verified target allowlist.

| Entry or dependency | Observed source and boundary | Verification method / open issue |
| --- | --- | --- |
| Host resolution | `public-tenant.ts` normalizes `Host`, rejects malformed and reserved names, and calls `resolve_public_tenant_by_host(text)`; the override is enabled locally/test or explicitly in dev. On the captured baseline the migrator owns that definer function; app can execute, worker and PUBLIC cannot. | `public-tenant.test.js` covers host handling; T007 must test ingress trust, override denial and route boundaries. Confirm proxy host validation separately; parsing alone is not proof of trusted ingress. |
| Public, bidder and staff routes | The route ledger and application grant table map the anonymous, verified bidder and active staff boundaries to observed table and column rights. App access is shared: RLS settings are not proof against arbitrary SQL as that role. | Exercise each route and direct app-role access, including wrong identity, ownership, role and pooled connection. Existing public, registration, proof, staff and bid tests are starting points, not proof of target permissions. |
| Bid and indirect enqueue | Captured `place_bid(...)` is a migrator-owned definer executable by app, not worker or PUBLIC. `queue_email_outbox(...)` is a system-owned definer executable by app, not worker or PUBLIC. Nested functions and triggers have their own effective identities. | Trace and exercise the complete nested chain and direct denial, outbox attribution, rollback and concurrency in bid, database and worker tests before changing grants. |
| Close and worker adapters | Captured `close_due_lots(integer,text)` is a system-owned definer executable by worker, not app or PUBLIC. Email, broadcast and settlement worker interfaces and permissive policies are listed in the worker table and catalog; worker lacks table-level CRUD on the captured public tables. | Verify each signature and effective nested identity, column rights, PUBLIC and inherited grants, claims and stale retries using the role verifier and worker/database tests. Table-level denial alone does not prove indirect denial. |
| Legacy WebSocket | Bidder and staff ticket routes issue scoped tickets; the authorizer validates the signed, expiring ticket, and the handler checks subscriptions against database registration or membership state. Registry and broadcast paths use separate infrastructure. | Use `websocket-*.test.ts` and `broadcast-worker.test.ts` as starting points; test ticket, subscription, revocation, stale connection and delivery boundaries. No `text/event-stream` or `EventSource` entry was found in the searched API and web source; this does not establish deployed routing or implement the planned SSE replacement. |
| Debug and external consumers | Debug routes are gated to local/test in source. Dynamic SQL, operator scripts, external database clients, schedulers and deployed routing cannot be fully established by lexical source or catalog inspection. | Test debug denial outside local/test; inventory actual consumers before changing a corresponding privilege. An unresolved caller blocks only the affected removal, not independent work. |

**Legacy bidder subscription increment, 2026-11-26.** A synthetic database test reproduced that a
new subscription was allowed after its user was suspended. The subscription query now also checks
the user's active status and that the registration's profile belongs to that user. The synthetic
regression passes for an active bidder, a suspended user and a deliberately mismatched profile;
the existing subscription unit tests and API typecheck pass. This governs a new subscription check;
it does not revoke an already registered connection, verify subsequent broadcast delivery or
replace the legacy stream with the planned SSE design.

**Signature-level entry inventory.** The table reproduces effective EXECUTE from the captured
001–074 catalog, including PUBLIC and memberships as measured there; `system` is the no-login
function-owner role, not an HTTP principal. `invoker` executes with the calling identity, while
`definer` runs as its recorded owner. The intent labels below are review conclusions for the
replacement boundary, not grants to apply mechanically. Exact target signatures, owners, effective
ACLs and direct helper use remain to be designed and verified with their replacements; never revoke
a source grant solely on this inventory. Production source references, trigger attachments, policies,
ACLs and lexical nested callers per signature are in the linked catalog. Unknown external and dynamic
callers remain unresolved, including schedulers and old adapters.

| Intent | Expected principal and verification method |
| --- | --- |
| staff | Verified, active staff through an operation-authorized API path; test each role, revoked identity, direct entry and nested rights, lifecycle and audit rollback in staff/API and database tests. |
| host | Trusted ingress through the public app path; test invalid/untrusted hosts, reserved names and override gating in `public-tenant.test.js` and T007. Host must not imply private authority. |
| bid | Verified, eligible bidder through the app bid transaction; `bid-placement.test.js` and `place-bid-function.test.js` must cover direct/indirect denial, replay, deadline and concurrency. |
| internal | Only the legitimate enclosing authorized operation or trigger should reach the helper; some currently have direct app or PUBLIC execution and some are invoked directly by staff services. Trace and replace each caller before narrowing; test direct denial and nested execution under actual owners, including readiness, invoice, outbox and bid/close tests. |
| worker | Worker adapter through a bounded function entry; validate state and claim/lease where applicable. Use corresponding close, email, broadcast and settlement worker and database tests, plus effective-role direct-table and nested-function denial. Provider bounce/complaint sources require separate authentication. |
| legacy | Worker-accessible but no captured production source caller: establish external/scheduled/older adapter usage; retain or provide a fenced compatible path until safely retired. Verify both allow/deny and claim/retry behavior; no-caller search is not evidence of absence. |
| trigger | Database trigger invoked by its table operation, with function owner or invoker identity as shown and attachment in the catalog; test authorized and denied underlying writes, trigger effects, audit/outbox and rollback. PUBLIC execution where observed must be assessed, not blindly revoked. |

| Captured signature | Owner / execution mode | Effective EXECUTE | Intended boundary |
| --- | --- | --- | --- |
| `approve_invoice(uuid,text)` | system_functions / definer | app, system | staff |
| `approve_invoices_for_auction(uuid,integer,text)` | system_functions / definer | app, system | staff |
| `assert_claimed_settlement_job(uuid,uuid)` | system_functions / definer | worker, system | internal |
| `auction_increment_for_amount(uuid,numeric,numeric)` | system_functions / definer | app, worker, system, migrator, public | internal |
| `audit_broadcast_outbox_event()` | system_functions / definer | system, migrator | trigger |
| `audit_email_outbox_event()` | system_functions / definer | system, migrator | trigger |
| `broadcast_outbox_operational_counts()` | system_functions / definer | worker, system | worker |
| `claim_broadcast_outbox_event(text)` | system_functions / definer | worker, system | worker |
| `claim_email_outbox_batch(integer,text)` | system_functions / definer | worker, system | worker |
| `claim_settlement_jobs(integer,integer)` | system_functions / definer | worker, system | worker |
| `close_due_lots(integer,text)` | system_functions / definer | worker, system | worker |
| `close_lot(uuid,uuid,text)` | migrator / definer | worker, system, migrator | worker |
| `close_lot_without_broadcast(uuid,uuid,text)` | migrator / invoker | system, migrator | internal |
| `complete_settlement_job(uuid,uuid)` | system_functions / definer | worker, system | legacy |
| `edit_staff_draft(uuid,uuid,uuid,jsonb)` | system_functions / definer | app, system | staff |
| `email_outbox_operational_counts()` | system_functions / definer | worker, system | worker |
| `enforce_auction_settlement_configuration_lifecycle()` | system_functions / definer | app, system, migrator | trigger |
| `enforce_global_trailing_close_lot_schedule()` | migrator / invoker | migrator | trigger |
| `enforce_proof_upload_intent_immutability()` | migrator / invoker | migrator | trigger |
| `enqueue_settlement_job_after_auction_close()` | system_functions / definer | system | trigger |
| `fail_settlement_job(uuid,uuid,text,text)` | system_functions / definer | worker, system | legacy |
| `link_invoice_outbox_from_payload()` | system_functions / definer | system | trigger |
| `load_claimed_invoice_email_snapshot(uuid)` | system_functions / definer | worker, system | worker |
| `load_invoice_email_snapshot(uuid,uuid)` | system_functions / definer | worker, system | legacy |
| `lock_staff_draft_auction_for_lot_creation(uuid)` | system_functions / definer | app, system | staff |
| `mark_broadcast_outbox_delivered(uuid,uuid,text)` | system_functions / definer | worker, system | worker |
| `mark_broadcast_outbox_failed(uuid,uuid,text,text)` | system_functions / definer | worker, system | worker |
| `mark_broadcast_outbox_retrying(uuid,uuid,text,text)` | system_functions / definer | worker, system | worker |
| `mark_email_outbox_bounced(uuid,uuid,text)` | system_functions / definer | worker, system | worker |
| `mark_email_outbox_complained(uuid,uuid,text)` | system_functions / definer | worker, system | worker |
| `mark_email_outbox_failed(uuid,uuid,text)` | system_functions / definer | worker, system | worker |
| `mark_email_outbox_retrying(uuid,uuid,text,integer,integer)` | system_functions / definer | worker, system | worker |
| `mark_email_outbox_sent(uuid,uuid,timestamp with time zone)` | system_functions / definer | worker, system | worker |
| `open_staff_auction(uuid)` | system_functions / definer | app, system | staff |
| `place_bid(uuid,uuid,uuid,numeric,text,text,jsonb)` | migrator / definer | app, migrator | bid |
| `place_bid_decide(uuid,uuid,uuid,numeric,text,text,jsonb)` | migrator / definer | migrator | internal |
| `place_bid_without_broadcast(uuid,uuid,uuid,numeric,text,text,jsonb)` | migrator / definer | migrator | internal |
| `prevent_invoice_immutable_mutation()` | migrator / definer | migrator | trigger |
| `prevent_invoice_line_mutation()` | migrator / definer | migrator | trigger |
| `process_claimed_settlement_job(uuid,uuid,text)` | system_functions / definer | worker, system | worker |
| `publish_auction_with_settlement_configuration(uuid,bigint)` | system_functions / definer | app, system | staff |
| `publish_staff_lot(uuid,uuid)` | system_functions / definer | app, system | staff |
| `purge_settlement_jobs(interval,integer)` | system_functions / definer | worker, system | legacy |
| `purge_terminal_broadcast_outbox(integer)` | system_functions / definer | worker, system | worker |
| `queue_broadcast_outbox(uuid,uuid,uuid,text,jsonb,text)` | system_functions / definer | system, migrator | internal |
| `queue_email_outbox(uuid,uuid,uuid,uuid,uuid,citext,text,jsonb,text)` | system_functions / definer | app, system, migrator | internal |
| `queue_invoice_winner_email(uuid,uuid)` | system_functions / definer | system | internal |
| `queue_outbid_email_from_bid()` | system_functions / definer | app, worker, system, migrator, public | trigger |
| `recalculate_registration_readiness(uuid)` | migrator / invoker | app, system, migrator | internal |
| `recover_stale_broadcast_outbox_processing(integer)` | system_functions / definer | worker, system | worker |
| `recover_stale_email_outbox_processing(integer,integer)` | system_functions / definer | worker, system | worker |
| `recover_stale_settlement_jobs(integer)` | system_functions / definer | worker, system | worker |
| `refresh_edit_version()` | migrator / invoker | app, worker, system, migrator, public | trigger |
| `resolve_public_tenant_by_host(text)` | migrator / definer | app, migrator | host |
| `retry_settlement_job(uuid,uuid,text,text)` | system_functions / definer | worker, system | worker |
| `settlement_configuration_readiness(uuid)` | system_functions / definer | app, system | internal |
| `settlement_job_operational_counts()` | system_functions / definer | worker, system | worker |
| `validate_auction_increment_schedule(uuid)` | migrator / invoker | app, system, migrator | internal |
| `void_invoice(uuid,text,text)` | system_functions / definer | app, system | staff |

This inventory does not establish the final privilege manifest or prove execution of candidate callers.
T012 must express the reviewed replacement manifest and verify it against fresh catalogs, including
schema, relation, column, function and inherited/PUBLIC rights; T007 and the operation-specific tests
must execute the relevant allow and deny cases. The unresolved external paths above block only changes
to their affected interfaces. No database was accessed for this inventory increment.

#### Chosen context and policy contract for implementation

Use transaction-local `app.current_actor_type`, `app.current_actor_user_id` and
`app.current_request_id`, set by the trusted API after token verification; public requests carry a
distinct public actor and no user. Retire tenant context only with its last policy and caller.
Worker credentials invoke worker-only functions; those functions derive job and claim authority from
locked stored state, not a caller-selected actor or a context flag. Request IDs are attribution,
never authority. Each transaction initializes all relevant values, rejects malformed or inconsistent
actor/user combinations, and clears them on commit or rollback. Nested functions must restore any
temporary overrides on normal and exceptional exits; avoid authorization based on mutable helper
flags where a locked row and explicit argument suffice.

The intended RLS predicate for a bidder row is an active user linked to the owned active profile
and the row's registration and auction; staff predicates require active user and installation access
with the operation's explicit permission. Updates require both old-row and new-row checks, immutable
ownership and validated relationships. Public reads use a separate published projection. Sensitive
columns need scoped views or functions and explicit grants in addition to RLS. For critical writes,
grant only a narrowly authorized transaction entry, with no direct bid or outcome mutation. No
permissive legacy policy may remain effective on the replacement path. Each predicate and grant must
be enumerated per operation in the implementation manifest and tested with the real effective role;
these rules are a design contract, not executable policies.

This selects the trusted-server/shared-role model with its documented limit: a holder of the app
credential able to run arbitrary SQL can forge these settings. Credential isolation and prevention of
SQL injection are prerequisites; these settings are not an independent identity proof. If that threat
model cannot be accepted for a deployment, a stronger database principal mechanism needs separate
design and review before cutover. Lock ordering for bid revocation, exact staff read projections and
the source-version catalog/caller manifest remain unresolved implementation inputs; do not infer
that this proposal has passed authorization or transition tests.

**T004 security review contract (agent, 2026-11-26).** The context and projection choices in this
section and the following two sections are the design input for replacement work, not evidence of
enforcement. Before each affected legacy safeguard is retired, review its exact implementation and
record tests for these boundaries:

| Boundary | Required decision and verification |
| --- | --- |
| Trusted context | Derive actor and user from the verified issuer, pool, subject and identity kind; never accept a request-supplied user or role. Initialize actor, user and request values within each transaction; check commit, rollback, exceptions, nested overrides and reused connections. Test forged HTTP identity separately from the known arbitrary-SQL shared-role limitation. |
| Staff projection | Resolve active user and installation access on each private request; authorize each operation and select only its permitted fields. Test O/M/F full readiness and S triage as specified below, including exports, action responses, alternate reads and unknown audit events. Deny withheld data rather than substituting unrestricted metadata. |
| Bidder ownership | Check active user, owned active profile, registration and auction relationship for each permitted resource operation; enforce old and new row ownership and immutable links on mutations. Test another bidder, mismatched relationships, direct database access, proof intent/completion and signed-link access. |
| Revocation | Serialize each mutation's fresh access decision with the relevant revocation path. A revocation that commits first denies the mutation; an already authorized mutation can finish before revocation completes. Reads started before revocation and issued signed links retain the separately stated limits. Use barrier tests for both orderings; do not assume a final bid lock order before T009. |
| Replay | Freshly authorize the same active user, owned active profile and registration before returning the stored result. An authorized matching replay has no new bid, deadline decision, extension, notification or business audit; changed input conflicts. A denied replay neither reveals nor overwrites the stored result. Test concurrent replay, revocation and connection reuse. |

The detailed role/field matrix, signed-link lifetime and concrete lock graph still require decisions
and implementation-level security review. The agent may conduct that review under the constitution;
record its author, reasoning and evidence and stop if a critical safeguard cannot be preserved or
verified. No test or replacement control is claimed by this design review.

#### Accepted access direction and proposed detailed projections

On 2026-11-25 the product owner accepted the access direction recorded in the
[feature specification](../../specs/001-tenant-free-transition/spec.md#accepted-access-direction).
Individual active identities and job-based permissions govern private access; bidders are limited
to their own permitted records, proof access is restricted and audited, and workers have narrow
job-specific access. Revocation prevents subsequent requests, subject to the documented treatment
of in-flight work and already-issued links. Application and database enforcement and tests are
required before existing controls are retired. This product decision does not approve an exact
permission matrix, link lifetime, database mechanism or completed security review.

For implementation planning, use the following proposed minimum projections. O, M, F and S denote the
four staff roles above. All require current active staff access; identifiers in these projections
are still private and must not be available to public or bidder roles. These are bounded design
choices, subject to the checks below, not a claim about current enforcement.

| Projection | Roles and fields | Exclusions and UI behavior |
| --- | --- | --- |
| Auction operations | O/M/S: auction and lot identifiers, titles, status, close time, current amount, final outcome and operational overdue/finalizing indicators. | No winner registration/profile identifiers in this projection. A separately authorized outcome detail for O/M/F may include them. F receives only the auction/lot context necessary for its authorized finance views. |
| Full registration readiness | O/M/F: registration and bidder identifiers, name and email, readiness and blockers, limits, deposit and proof metadata, review details and notes as required for review. | S has no full detail, proof URL or review action. Authorization must also cover equivalent fields in exports and action responses. |
| Support triage | O/M/S: auction and registration identifiers, bidder display name, readiness status and coarse blocker category sufficient to route a case. | Exclude email, deposit amount, proof metadata, manual-block reason and staff notes. S sees no link to full detail or proof review; a withheld field is represented as unavailable, not as an asserted empty value. If support cannot perform a necessary task with these fields, review a specific addition before exposing it. |
| Audit and operational failures | O/M/F/S audit list with a reviewed safe event projection; O/M/S failure oversight with bounded diagnostic fields. | Neither list gives unrestricted audit metadata, notification payloads, recipients or proof information. Define allowed action-specific fields, and do not return arbitrary JSON metadata to a less privileged role. |

These projections change existing response and UI expectations; implement validators, links and
rendering in the same release. Test exact serialized fields, including list, detail, export, audit,
action responses and alternate queries. Verify S cannot infer a withheld reason from a detailed
blocker or a navigation target. Test O/M/F full review, S triage and denial, and clear protected
state on 401/403, sign-out and identity/scope change. The role/field choices are a planning baseline;
they do not settle every event's safe audit fields or establish a new product permission.

For mutating actions, the intended ordering is: authenticate the request; start the transaction;
obtain the locks required to serialize the actor's active status and applicable staff access or
bidder profile with the corresponding revocation; re-read authorization under those locks; then
make the business decision with its resource locks held. If revocation commits first, the new
operation is denied. If the operation obtains its authorization decision locks first, revocation
waits until it commits or rolls back; a completed action is not undone. Revocation paths must use
the same serialization protocol. An already-running authorized read may finish after revocation
commits, but a later request must check access and fail. An
already-issued signed URL remains usable until its own expiry or separate storage revocation.

For bids this is a **candidate protocol**, not a final lock order: preserve the registration advisory
lock, lot lock and sorted affected-registration locks; arrange identity/profile status locks and
their revocation paths in one globally consistent order after examining close, staff decisions and
all other writers. Once every required lock has been acquired, re-read active status and eligibility
and capture the agreed single `clock_timestamp()` decision time before evaluating the locked close
deadline and soft close. Do not accept a bid on a status read made before waiting. Test revocation
before and after the decision lock, a bid waiting across the close time, concurrent bidder limits,
close versus bid and deadlock/timeout retry. Ensure an idempotent replay cannot place a second bid
or reveal a stored response to a now unauthorized requester; specify replay authorization separately
from the original decision. Preserve retained rejection and audit semantics on denial.

Source migration 039 reads user and profile status before its registration advisory lock and uses
`now()` for its shown deadline check. Migration 048 rewrites function definitions, so inspect the
effective final body before asserting its present behavior. The canonical decision-time rule already
requires wall-clock time after all required locks and remains unimplemented/unverified there. The
candidate protocol does not authorize altering auction logic until its full lock graph is reviewed
and the prescribed transaction and concurrency tests pass.

#### Caller evidence and implementation handoff

**Review increment, 2026-11-25.** Docker socket access was denied and
`pg_isready -h 127.0.0.1 -p 32768` returned no response. The earlier catalog observations above
remain historical evidence; this session did not establish that container's state or verify its
effective ACLs. The source baseline is migrations 001–074, not an assertion about any deployed
database. Migration 048 rewrites the bid decision's increment expressions; 050, 052 and 053 also
rewrite that body. Migration 055 wraps the bid and close functions, and 056 rewrites close. Capture
the resulting definitions from a fresh catalog rather than treating migration 039 as the final body.

**Fresh synthetic baseline, 2026-11-25.** The user created a separate persistent PostgreSQL 16
container, applied migrations 001–074 and ran the existing role verifier successfully. A read-only
catalog query from the agent using host access returned 59 non-extension public functions and
corroborated the previously noted effective execute access for the bid chain, readiness helper,
two invoice snapshot signatures and PUBLIC-executable increment and outbid trigger helpers. It
also confirmed PUBLIC execution of the invoker trigger `refresh_edit_version()`. This is a fresh
empty synthetic schema, not a rehearsal of data preservation or proof of the complete caller,
table/column, inherited-privilege and policy manifest. The verifier's pass is not that manifest.

**T001 baseline and permitted scope.** This observation is historical, not a claim about the
current state of that container or any deployment. The permitted work is local review and
verification with fictional data on a new, isolated disposable PostgreSQL cluster. Do not modify,
reset or remove an existing database or cluster without authorization; role setup changes
cluster-wide roles. Existing development data need not be preserved, but that decision does not
authorize its deletion. Real customer data and deployed AWS verification are outside this task.

For a fresh synthetic baseline, follow [local development setup](../local-development.md#create-a-disposable-postgresql-cluster),
including inspection of environment and dotenv settings, creation of a new cluster, role setup and
the migration chain. After migrations, set `DB_ADMIN_URL` to that cluster's administrator
connection and run `npm run db:verify:roles` from the repository root. The verifier reads the
catalog and reports `Local database roles verified.` on success; investigate failures before
continuing. It checks role attributes, selected schema and database privileges, and protected-table
existence, RLS, ownership and effective worker table/column privileges. T011 added an explicit
source-baseline inventory alongside tenant-column discovery; T012 tracks the replacement manifest
and remaining checks. A pass does not establish a complete privilege or policy manifest. The T001
documentation update did not connect to or modify a database or repeat the historical verification.

**T011 verifier increment, 2026-11-26.** The explicit source inventory includes the captured
tenant-scoped tables, with the existing non-FORCE `tenant_domains` policy treated separately.
On a disposable synthetic database, a transactionally rolled-back table with no `tenant_id`
confirmed failure on an absent table, disabled or unforced RLS, app/worker/system-function
ownership, and effective worker SELECT/INSERT/UPDATE column or DELETE table rights, including
a PUBLIC column grant. The tenant migration suite passed 7/7 and `npm run db:verify:roles` passed.
This is source-baseline protection, not the final target manifest: callers, function ownership,
RLS policies and effective target privileges still require T012 and replacement verification.

The product owner accepted the audit and information-exposure direction on 2026-11-25; see the
[feature specification](../../specs/001-tenant-free-transition/spec.md#accepted-audit-and-information-exposure-direction).
That decision accepts role-appropriate views, preservation and protection of audit history, safe
bid retries, and controlled recording of security-relevant denials. It does not approve each event's
fields, denial categories or audience, retention, an exceptional correction/deletion process, or the
required security review and verification.

For the target audit list, use a positive action-specific allowlist, applied before serialization
for every role. Common fields are event ID, timestamp, action, actor type and actor user ID,
request ID, and applicable auction and lot IDs. Registration and bidder identifiers are available
only to O/M/F in authorized registration-related events; S receives the separately authorized
triage registration ID where needed. For auction/lot lifecycle events expose only status and
version changes; for registration, proof and deposit events expose only the action and coarse
outcome, not reasons or payment details. Bid and close events may expose lot-level outcome and
amount only where the same role can read that lot projection. Failure events expose a stable
error category, not raw error text. Unknown actions expose common fields only. Do not serialize
arbitrary `before_state`, `after_state`, `reason` or `metadata`, object keys, URLs, email addresses,
notification payloads, proof information, notes, or free text. This limits the read projection,
not the authorized durable audit record; preserve required audit data and retention. Test every
known action and an unknown action using adversarial nested values, alternate routes and exports.

**T005 audit projection review (agent, 2026-11-26).** Apply the common fields and role constraints
above, then add only the typed fields listed for an explicitly mapped action. A missing, malformed
or unexpected field is omitted; do not fall back to raw state or metadata. The examples identify
source action families, not a complete list of action strings or evidence that the replacement exists.

| Action family | Additional permitted read fields | Recording and redaction checks |
| --- | --- | --- |
| Auction/lot lifecycle and draft changes (for example `auction.updated`, `lot.updated`) | Validated old/new lifecycle status and version, when present and authorized. | Retain the consequential change and actor transactionally; exclude draft descriptions, notes and arbitrary before/after objects. |
| Bid decision and lot close | Authorized lot-level result and amount; bidder or registration identifiers only under the role restrictions above. | One consequential audit for a committed decision or outcome; rollback with the transaction. An authorized replay creates no second business event. Do not expose rejected request payloads or proxy maxima. |
| Registration, terms, proof and deposit (for example `bidder.registered`, `bidder.terms_accepted`, `proof.uploaded`) | Validated coarse outcome/status; registration and bidder identifiers only under the applicable O/M/F or S triage rule. | Record required authorized proof view/review and state changes without document contents, object keys, URLs, payment details, reasons or notes in the projection or logs. |
| Staff access grant, role change and revocation | Validated operation and coarse outcome, plus affected staff identifier only when the viewing role is authorized to see it. | Attribute the actor and affected identity in the protected durable record; test grant, change, use and revocation and their transaction boundaries. Final viewer roles and event names require the implementation review below. |
| Email, broadcast and operational failure (for example `email.failed`, `broadcast.failed`) | A bounded, enumerated failure category where the viewing role is authorized for that operational projection. | Exclude recipients, message payloads, raw provider errors and free text. Confirm that the category itself does not disclose private information. |
| Unknown action or denial | Common fields only for an unknown action; security-denial recording and its audience remain subject to a separate policy. | Never copy unrecognized metadata or return the information sought by a denied request. A denied replay must not expose or change the stored result. |

Before implementation, map every actual event name and field to its allowed roles and validate
equivalent list, detail, export and alternate-route projections. Decide the security-denial categories
and audience, affected-staff visibility, retention and exceptional correction/deletion procedure;
review the exact typed mapping and access tests from the security and product perspectives. These
reviews may be performed by the agent under the constitution; record decisions and evidence. T006
must test nested adversarial values, all roles, unknown events, replay and revocation against the
replacement before retiring the current protection. This review did not change or verify runtime code.

**Audit list increment, 2026-11-26.** The staff audit list now constructs a positive projection
instead of recursively returning arbitrary state, reason or metadata. It returns only enumerated
status/version values and, for permitted bid/close actions and roles, a numeric amount; unknown
actions receive common fields. Registration identifiers are constrained by action and role, and
support cannot filter by a withheld bidder profile. Bidder-profile filters cannot reveal whether an
unknown action belongs to that profile. The response includes event and actor user IDs; the staff
screen displays the actor ID. Durable audit rows and tenant protections were not changed.

The API audit suite passed on the disposable 001–074 synthetic database, including all four roles,
nested unexpected text, unknown actions and filter behavior; API and staff TypeScript checks and
the staff build passed. This is an incremental list projection, not complete authorization or audit
acceptance: actual replay/revocation side effects, every event's final mapping, exports and other
retrieval paths, role revocation, and database-side replacement boundaries still require their
respective tests. Unmapped details are deliberately withheld pending review.

A focused synthetic bid API test compared the stored response, bid and attempt counts, total
lot-audit and outbox counts, and lot/registration state before and after an authorized replay and
again after denying a replay following committed user suspension. They were unchanged. This covers
the subsequent-request boundary only: it does not verify revocation racing an in-flight bid, nor
does it establish the separate policy or event for recording revocation.

For idempotent bid replay, first freshly authorize the same active user and owned active bidder
profile and registration, under the reviewed revocation protocol. A revoked or mismatched requester
receives an authorization denial without the stored payload. An authorized replay returns the
original result without a new deadline or eligibility decision, bid, audit side effect or extension;
a changed request remains a conflict. Authorization denial must not overwrite the stored result.
This decision does not settle retention or the canonical response contract.

The source lock evidence is not a complete graph. Migration 039 acquires the requester's
registration advisory lock, claims or locks idempotency, then locks the lot and affected
registration rows in UUID order; later proxy rows are locked. Staff registration decisions and
limits lock the registration row; lifecycle and draft operations in 068 and 071–074 lock auction
before lot. If a future bid locks lot and then requests auction while a staff path holds auction
and requests lot, those paths can deadlock. Conversely, acquiring an auction-exclusive lock for
every bid could serialize an entire auction. Neither observation proves a complete safe order.
The review must enumerate all locks, implicit foreign-key/trigger locks and wait edges for bid,
close, withdrawal, lifecycle, status revocation and staff changes, including the dynamic rewrites.
It must choose compatible lock modes and retry/timeout rules, prove no cyclic wait in the proposed
graph, and test the graph with barriers on two or more connections. The bid specification requires
backend/database and auction-domain review before implementation, plus security and operations
review. The agent may perform these reviews under the constitution. Record authorship, decisions and evidence in both bid and close contracts. Until that
review, the candidate is not an implementation-ready approved lock order.

The current non-test API source calls `recalculate_registration_readiness(uuid)` directly from
both staff decision and limit services, `settlement_configuration_readiness` from the staff
configuration service, and `load_claimed_invoice_email_snapshot` from the email worker. The
historical migration sources also contain readiness calls in bidding and closing, settlement
readiness in publication, and generic email queue calls in bid/close, invoice approval and
settlement generation. The effective versions and dynamically rewritten functions, rather than
every historical definition, determine the actual calls at a source version. There is no direct
production API call to the generic queue in this source search; this is not proof that an external
client or a nested database function cannot call it.

Before each implementation release, create a versioned machine-checkable manifest covering each
effective entry signature, caller, execution identity, owner, allowed role, table/column rights,
RLS and expected denial. Include trigger and policy functions, default and inherited privileges,
scripts, tests and any identified external consumers. For each row link one positive and one
negative test and record whether its old signature needs coordinated retirement. Compare catalog
output and source search to the manifest; a missing object, unknown caller, unintended grant or
unverified nested execution fails the gate. Explicitly include readiness, publication, both invoice
snapshot signatures, generic enqueue, audit and all worker claim/transition paths. A source search
alone cannot establish effective ownership or execute privileges.

Implement and verify on a new disposable synthetic installation in bounded stages: first the
manifest and a verifier with deliberate failing fixtures; then replacement authorization paths
isolated from legacy permissive policies; then adapted transaction and worker entry points with
their least-privileged owners; finally the append-only schema/key transition and revised seed.
Run the full migration history at each relevant baseline, reconcile pre/post counts and key links,
and test migration failure, restore and forward-fix as described above. No stage may use an
existing database without a separately reviewed preservation decision. Record exact versions,
commands and observed results; a planned test is not a passed test. The bid lock and decision-time
design also remains subject to the reviews identified in the bid transaction specification.

---

### 2. Design Principles

#### 2.1 PostgreSQL owns critical auction truth

The application may cache, project, export, or broadcast auction state. Those are read models or delivery mechanisms. The source of truth remains PostgreSQL.

The bid engine and lot close engine must be recoverable from stored records, not from worker or API process memory, browser state, CloudWatch logs, SQS messages, Redis, or SSE events.

#### Assessment of external PostgreSQL feedback

The user supplied an expert review of the 001–074 synthetic baseline; reviewer identity, review date,
methods and inspected evidence were not supplied. Treat it as substantive feedback, not a named
approval of a replacement. This assessment updates the earlier handoff; replacement controls,
barrier tests and restoration remain unimplemented and unverified.

**Blocking transaction findings.** The catalog establishes conflicting acquisition orders: bid
holds registration advisory then lot and can subsequently update auction; direct close holds auction
then lot and later requests the winner advisory lock. The batch also holds a selected lot before
calling the auction-locking close wrapper. These inversions are a source-level design defect capable
of deadlock under the documented schedules, although actual blocking and a deadlock have not been
reproduced. The current bid/close/batch composition is not an acceptable target for implementation;
retry is a recovery measure, not a substitute for correcting the graph. Review all relevant explicit
and implicit locks, modes and upgrades; the graph must include staff, revocation, proxy and outbox
paths, triggers, foreign keys and lock identity. Add declared lock and authorization-boundary
sequences to the independently specified manifest and check each path's ordered subset against a
canonical **partial order**, including dynamic and conditional paths. A lexical check cannot prove
completeness; supplement review with barrier-controlled tests.

The auction-wide transaction advisory root is now the agreed correctness-first direction for both
closing modes; see the [bid](bid-transaction.md#agreed-auction-lock-direction) and
[close](lot-closing.md#close-timing-and-shared-lock-review) contracts. The complete protocol is not
yet approved, implemented or verified. It
serializes all transactions taking that exclusive key, and only prevents a cycle if every competing
path takes the same conflicting key before any other shared lock. A per-lot key does not serialize
two lots competing for the same registration's limit, or a global user revocation by itself. An
auction root does not serialize a user-wide revocation unless that revocation participates in a
well-defined shared lock protocol. The proposed example's different row orders are safe only if a
common exclusive root actually covers every conflicting operation and cannot be bypassed. Preserve
the required registration advisory lock unless the governing rule is reviewed and changed. Choose
and human-review key namespaces, acquisition order, cross-auction revocation, fairness and contention;
measure auction-wide contention under representative load. An auction-row-first alternative must also
respect that advisory-lock requirement.

Do not retain `close_due_lots` as a lot-locking batch that then enters the existing auction-locking
wrapper. A narrow non-locking candidate selector followed by a single-lot transaction that takes the
reviewed locks and rechecks due status is a candidate; overlapping workers may discover the same
candidate, so prove progress, fairness and exactly one committed outcome. A separate durable claim
with token and lease is an alternative only if justified and separately designed, including crashes,
expiry and fencing. The expert's suggestion to store a lot `closing` processing state conflicts
with the existing derived `finalizing` contract; do not introduce it or a new claim table as part of
this review. `SKIP LOCKED` is not inherently unsafe, but cannot repair an inverted downstream graph.
Partition-movement errors are not an established current issue; review them only if partitioning is
introduced. See PostgreSQL's [explicit locking guidance](https://www.postgresql.org/docs/16/explicit-locking.html).

**Isolation, timing and retries.** Use `READ COMMITTED` as the proposed review baseline, not a claim
about a verified replacement. After acquiring the corresponding locks, read or re-read current lot,
leader, registration counts, eligibility and governing auction/deadline state; do not rely on values
cached before waits or on unrelated unlocked rows staying stable across statements. Capture one
`clock_timestamp()` after all required decision locks and current deadline reads. Time-dependent
index predicates or generated values are not a deadline enforcement mechanism; index stored deadlines
for candidate discovery and recheck time under locks. Higher isolation would require a revised snapshot
and retry analysis. For `40P01` deadlock and `40001` serialization failures, roll back and retry the
whole transaction only when safe, bounded and observable, with fresh authorization and decision time;
distinguish `55P03` lock timeout and `57014` statement cancellation and set an explicit policy.
Existing functions also raise `40001` for application-defined conditions, so inspect the originating
operation rather than assuming every such code is an automatic retry. Handle uncertain commits through
idempotency, not blind replay. Current bid routing retries `40001` and `40P01` once after rollback;
this observation does not establish the proposed contract. See [transaction isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

**Definer and privilege gates.** Every replacement application `SECURITY DEFINER` function requires a
reviewed no-login owner with only necessary privileges, a pinned trusted search path with `pg_temp`
last, and no effective PUBLIC execute unless an explicit security-reviewed exception is documented.
Create or replace and set its intended ACL in one transaction as the correct owner; audit existing
functions without changing legacy controls prematurely. Review schema CREATE rights, schema-qualified
objects, types/operators, RLS and nested invoker/definer identities. Establish global function default
privileges for **each actual creating role**, including `SET ROLE` cases, and compare `pg_default_acl`
as well as explicit ACLs. Per-schema default revokes cannot undo a global PUBLIC grant. Check named
roles with effective-privilege functions, recursively assess membership and PostgreSQL 16 SET/INHERIT
options, and inspect PUBLIC grants via expanded ACLs and default ACLs; PUBLIC is a pseudo-role, not an
ordinary login to assume exists as an argument to `has_function_privilege`. Expand effective column
and table privileges separately. Reject unclassified functions, policies, callers and privilege
changes; retain an independently reviewed expected manifest and compare it with generated observed
catalog state, rather than automatically accepting generated rights as the baseline. Static body
analysis cannot prove dynamic SQL or nested authorization, so test both allowed and denied paths.
Sources: [safe SECURITY DEFINER functions](https://www.postgresql.org/docs/16/sql-createfunction.html)
and [default privileges](https://www.postgresql.org/docs/16/sql-alterdefaultprivileges.html).

For each mutating entry, the manifest must identify the concrete user/access/profile/registration
lock objects and corresponding revocation paths, not merely an abstract decision point. Disposition
`fail_settlement_job` and `purge_settlement_jobs` individually: retain with a named caller and tested
role, or retire/restrict through a reviewed compatible change after checking external consumers and
historical data. Once authorized purpose-specific email paths replace every caller, remove app access
to generic enqueue and prove arbitrary recipient/template/payload denial; do not revoke early.

**Pool and maintenance gates.** The current API uses `pg.Pool` and releases connections; no pool
reset policy was established by this source check. `SET LOCAL` resets on transaction end but does not
remove session state. Prohibit session-level authorization state and session advisory locks by design;
test for leaked settings, role, temp objects and locks after commit, rollback, caught errors and
connection reuse. If the reviewed threat model requires a full physical-session reset, `DISCARD ALL`
or destroying the connection are candidates: `DISCARD ALL` runs outside transactions and clears
prepared statements and other session resources, so verify actual pooler mode, driver compatibility,
reset execution and error handling. Do not assume a `server_reset_query` setting applies to this
Node pool. No reset command is a replacement for preventing arbitrary SQL with the shared credential.
See [DISCARD](https://www.postgresql.org/docs/16/sql-discard.html).

Before any approved cutover, enforce and verify an environment-specific barrier against application,
worker and scheduled connections, drain/terminate or explicitly reconcile existing sessions, and
prove only the controlled migration/backup access remains before the final snapshot and throughout
the switch. Revoking CONNECT affects future connections and must account for PUBLIC, membership and
privileged identities; it does not end current sessions. `ALLOW_CONNECTIONS false` can also prevent
the migration/restore connection, so an administrator access and recovery plan is required. Neither
mechanism is selected or authorized here. After any restore, reconciliation of outbox, dedupe,
provider evidence, proof objects, signed access and other external effects is a **resume gate**.
When provider evidence or idempotency is unavailable, quarantine uncertain deliveries for a named
operator decision; do not assume the provider can enumerate sends or deduplicate retries. The
populated synthetic rehearsal must include valid historical nulls, disabled users and staff, pending
and in-flight work and linked proof references; deliberately orphaned or inconsistent rows are
separate preflight-rejection fixtures, not automatically accepted historical data. Compare stable
records and intended mappings, and explicitly explain permitted differences rather than assuming
byte-identical rows after schema changes.

**Review state.** Complete review of a concrete protocol remains open, as do security and
operations reviews. The 2026-11-26 autonomous delivery decision permits the agent to conduct these
reviews; record authorship, date, source version and evidence. This supplied feedback does not
certify a chosen protocol or authorize conversion of any database.

#### Source caller classification and transaction review handoff

The [source catalog](../evidence/2026-11-25-tenant-transition-source-catalog.json) now includes
migrator effective function execution and, per signature, candidate production source references,
incoming effective-body references and trigger attachments. Of 59 functions, 34 have candidate
production-source references, 14 have incoming function-body references and 11 have trigger
attachments; these groups overlap. The scan identified no caller for `fail_settlement_job` or
`purge_settlement_jobs`; both remain worker-executable. `complete_settlement_job` and the legacy
`load_invoice_email_snapshot` have test but no detected production source callers. This does not
authorize removal: establish whether schedulers, operational scripts, external clients or dynamic
SQL use each entry, and exercise its replacement or retirement. Name-only matching does not resolve
overloads or prove that a candidate path executes. Trace policies, dynamic SQL and actual execution
identities separately. The machine-readable snapshot records observed rights; an independently
reviewed expected-privilege manifest and positive/negative tests are still required.

Selected execution identities constrain the replacement. App invokes the migrator-owned bid
wrapper, whose definer chain runs as migrator; its nested increment and queue functions execute as
their system-function owner, and readiness is invoker-security. The worker invokes the system-owned
close batch, which calls a migrator-owned definer wrapper; the inner close is invoker-security and
therefore executes as the wrapper's effective identity. The snapshot shows the necessary named-role
execute privileges for these observed edges; it does not establish that policies allow the desired
rows or that calls succeed. `PUBLIC` execute remains effective on the increment helper, outbid trigger
function and `refresh_edit_version`; review and remove only as the owning role when safe. The
migrator is a member of the no-login system-function role but is `NOINHERIT`: distinguish its direct
effective privileges from an explicit role switch, and test that app and worker cannot assume a
privileged owner. No owner, privilege or membership was changed.

For human transaction review, use these concrete schedules as acceptance cases, not an approved
order:

| Schedule with barrier after the first lock | Required result of reviewed replacement |
| --- | --- |
| Trailing-close bid holds lot; staff lifecycle or direct close holds auction; each requests the other's row. | No cyclic wait; retain auction lifecycle integrity and the agreed bid deadline. |
| Batch close holds selected lot; direct close holds auction and waits for that lot; batch requests auction. | No cyclic wait; one final outcome and one set of transactional side effects. |
| Bid holds its registration advisory lock and waits for a lot held by close; close requests that same winner's advisory lock. | No cyclic wait; count and winner state remain consistent. |
| Bid waits across the deadline; close or staff changes the relevant state; revocation commits before or after the decision lock. | Fresh locked state and one post-lock wall-clock time determine the result; revoked authorization and late bids fail, and replay does not re-execute the bid. |
| Two bids on different lots affect the same registration or exchange leaders; proof review and limit changes contend. | Winning limits and readiness hold, affected registrations are consistently ordered, no partial audit/outbox effects occur, and deadlock/timeout retry is bounded and visible. |

The reviewers must also settle first/last-lot auction transitions, applicable lot versus trailing
auction deadlines and extension caps, lock modes and upgrades, foreign-key and trigger waits, and
whether any candidate serialization is acceptable under representative contention. A shared auction
lock that is later upgraded can itself deadlock; a blanket exclusive auction lock serializes
participating transactions. The transaction-scoped auction advisory lock direction is now agreed;
its detailed graph and capacity remain to be reviewed and measured. Re-read state after waits, include transaction rollback and retry,
and test using independent connections with explicit barriers and bounded timeouts. The user-facing
bid result after a retry must reflect a fresh decision; do not silently replay a previously failed
transaction as an accepted result. Backend/database and auction-domain review remains required
before implementation, with security and operations review of the adjacent controls; the agent may perform it under the constitution.

#### Source baseline evidence and shared-lock review, 2026-11-25

The separate synthetic container was running with restart policy `unless-stopped` and loopback
port 32769 at inspection; PostgreSQL reported 16.14. Read-only catalog inspection produced the
[versioned source catalog and candidate caller manifest](../evidence/2026-11-25-tenant-transition-source-catalog.json).
Its 74 recorded migration checksums match the current files. It contains 59 non-extension public
function signatures, owners, security modes, settings, ACLs and effective execute rights for app,
worker and system-function roles; 28 relations and their ACLs and effective named-role table and
column rights; 89 policies; 12 triggers; role attributes, memberships, schema and default ACLs.
Function references in runtime source and nested bodies are lexical candidates, including tests,
not a verified call graph. PUBLIC relation and column rights require interpreting the recorded ACLs;
the catalog is not a target allowlist or proof of row access. Catalog output cannot identify external
consumers, dynamic SQL or prove nested permissions. Resolve every candidate and unclassified caller,
overload, effective execution identity, policy interaction and intended denial before changing a
privilege. Record test links and reviewed expected rights in the implementation manifest; the
snapshot alone does not satisfy that gate. The database was not seeded, mutated or converted.

The effective 074 function definitions establish stronger source evidence than the earlier 039
reading. `place_bid_decide` takes the bidder registration advisory lock before the lot row and
sorted registration rows, checks its deadline with transaction-start `now()`, and conditionally
updates the auction for trailing close after holding the lot. `close_lot` locks the auction before
calling its inner function, which locks the lot and then the winner advisory and registration locks.
`close_due_lots` first locks selected lots with `FOR UPDATE SKIP LOCKED` and then calls the
auction-locking wrapper. Staff lifecycle and draft actions also acquire auction before lot; staff
registration decisions and limits lock registration, while proof review locks proof and registration.
Consequently the observed graph has potential cycles: a trailing-close bid holding lot can wait for
auction held by close or staff waiting for that lot; the batch selector can hold lot while waiting
for an auction held by a direct close waiting for that lot; and a bid holding a registration advisory
lock can wait for a lot held by close waiting for that advisory lock. These are derived wait edges,
not experimentally reproduced deadlocks. Foreign keys, triggers, proxy rows, staff proof and
revocation paths must be included before asserting a complete graph. The effective use of `now()`
does not satisfy the agreed post-lock wall-clock decision rule; no replacement is implemented.

**Synthetic deadline barrier, 2026-11-26 (agent observation).** On a new disposable PostgreSQL 16
cluster with migrations 001–074 and synthetic data, `bid waiting on a lot past its deadline is
rejected` in `packages/db/tests/place-bid-function.test.js` confirmed the bidder was blocked by a
held lot lock before the scheduled deadline. The lock was released after the database clock passed
that deadline; the current function returned `accepted`, whereas the required result is
`LOT_CLOSED`. The case is marked TODO because the replacement is not implemented. This reproduces
the stale-decision-time defect for this schedule; it does not establish the full lock graph or
cover close or revocation. Do not treat the TODO result as a passing safeguard.
On a repeat run, the database clock showed 1,960.534 ms remaining when blocking was confirmed and
103.589 ms past the deadline immediately before the lock was released; the result was again
`accepted`. These are measurements of one deliberately delayed source transaction, not a load
distribution or evidence about replacement decision time.

**Additional barriers, 2026-11-26 (agent observation).** Against a separate disposable PostgreSQL 16
001–074 synthetic build, a bid blocked on the lot proceeded as `accepted` after a separate
transaction committed suspension of its user; the required later authorization check would reject
it. A batch close was also made to wait while another transaction held the auction row; when that
transaction attempted to close the batch's selected lot, PostgreSQL detected a deadlock (`40P01`)
and aborted the direct close. The close fixture sets its selected lot's deadline far in the past to
make it the first candidate. These tests use confirmed blocking waits and bounded statement timeouts.
They are TODO regression cases, not passing replacement verification or proof of every possible
schedule. T009 must coordinate user revocation and all participating auction paths, not merely change
the deadline clock.

#### Protocol contention probe, 2026-11-26

An agent ran a local microbenchmark against the disposable PostgreSQL 16 synthetic build. Each client
ran 20 transactions at `READ COMMITTED`, taking a shared advisory gate, an exclusive auction advisory
lock, sleeping 5 ms to simulate work, and committing. Wait is elapsed client time for the auction
lock call; throughput includes transaction overhead. Keys were shared for the first three cases and
distinct per client for the last. No application bid, network load, deadline or business data was
involved; these figures are not a production capacity or near-deadline test.

| Concurrent clients | Auction keys | Transactions/s | Lock wait p50 / p95 / max (ms) |
| --- | --- | ---: | --- |
| 1 | 1 | 106.4 | 0.45 / 2.07 / 2.70 |
| 4 | 1 | 132.3 | 20.02 / 23.80 / 24.32 |
| 16 | 1 | 141.7 | 101.55 / 119.92 / 123.63 |
| 16 | 16 | 1653.0 | 0.46 / 1.72 / 3.77 |

The result shows the expected queueing cost of serializing one auction and is only an illustrative
lower-complexity probe. T009 still requires representative bid/close workloads, measured near-deadline
delays, gate contention during revocation, clock and timeout behavior, and review of the complete
graph. Capture hardware, PostgreSQL settings, workload and failures in the final capacity evidence.

A second opt-in probe (`AUCTIONPRO_RUN_LOCK_PROBE=1` and test-name pattern `synthetic auction-lock
bid contention probe` in `packages/db/tests/place-bid-function.test.js`) used four clients to make
32 real synthetic `place_bid` calls for one auction, with the candidate shared gate and auction lock
acquired by the test before each existing function call. It completed 32 calls in 0.401 seconds
(79.8 calls/s); auction-lock wait p50 was 25.59 ms, p95 109.64 ms, and maximum 122.70 ms. One bid
was accepted and 31 rejected because every request used the same amount. This small, rejection-heavy
run measures the current bid function under a test wrapper, not the replacement protocol or a
representative peak workload. It also does not measure near-deadline decisions, closing, revocation,
retries or external latency. Run it only on a new disposable synthetic database: its fixture creates
and cleans test records.

The probe was then changed to alternate two bidders and increase request amounts. A second run of
32 calls at four-client concurrency produced 16 accepted and 16 rejected results in 0.736 seconds
(43.5 calls/s); auction-lock wait p50 was 43.90 ms, p95 218.66 ms and maximum 244.27 ms. This
remains a small single-auction synthetic sample without close workers or production network load,
not a release capacity target. The local environment exposed eight CPUs; the disposable server was
PostgreSQL 16.14 with `max_connections=100`, `shared_buffers=128MB` and `READ COMMITTED`. The test
still wraps the legacy function rather than executing a complete replacement protocol.

The `candidate revocation gate orders in-flight and subsequent synthetic transactions` test passed
on the same synthetic build: an exclusive gate request waited for an existing shared holder, a
later shared request waited behind it, and the later transaction read the committed suspended user.
This directly tests the proposed PostgreSQL lock ordering with a manually applied gate; current
application and worker paths do not yet acquire it, so it does not verify production revocation.

The authorization decisions above are the implementation baseline: action-specific positive audit
allowlists, role-specific staff projections, fresh authorization before stored bid replay, and
serialized mutating authorization against revocation. They do not authorize raw arbitrary SQL under
a shared application credential, expose arbitrary audit JSON, or settle the lock protocol. Preserve
the complete durable audit record; projections and durable retention are separate decisions. The
baseline is subject to security and product review of actual roles, each event and field, and equivalent
exports and alternate routes. Unknown audit actions receive common fields only until reviewed.

**Required reviews and release gates:** backend/database and auction-domain review must cover a single shared bid/close/withdrawal/staff/revocation lock graph, deadline interactions,
lifecycle and retry semantics in both transaction contracts. Security must review principal derivation,
revocation, field projections, all effective ACLs, RLS and definer owners; operations must review clock,
timeouts, worker recovery and migration/restore. The agent may perform these reviews under the constitution; record authorship, decisions
and evidence. Complete protocol review remains outstanding. A compatible order must address both identified
lock inversions and registration advisory locks under the agreed auction-wide direction; verify
foreign-key and trigger locks and use barrier-controlled concurrent tests. Only capture
one `clock_timestamp()` after all required decision locks and fresh deadline reads, as the canonical
bid contract requires. Do not treat the illustrative order in either legacy contract as approval.

**T002 review responsibilities:** The product owner authorized autonomous technical review on
2026-11-26. Named assignments are not a prerequisite; record the author, decision, evidence and
remaining risks for each review. Agent review is not human approval, and the constitution’s stop
conditions and separate release acceptance still apply.

| Perspective | Decisions and checks |
| --- | --- |
| Auction domain / product | Bid, close and withdrawal behavior in both closing modes; deadlines, extensions, lifecycle, interventions and retries. |
| PostgreSQL / backend | Complete shared lock graph, revocation coordination, post-lock decision time, retry protocol and transaction evidence, including implicit locks. |
| Security | Trusted principal and context, authorization and revocation, effective privileges, RLS and function ownership, proof access, audit fields and projections. |
| Operations | Clock and timeouts, contention and capacity, worker recovery, migration and restoration procedures, and operational readiness evidence. |

These are required review perspectives, not claims that the underlying reviews or verification are complete.

**Transition rehearsal plan:** after the reviews and replacement design are ready, use a new disposable
synthetic instance, capture source version and checksums, role/catalog snapshot and representative
linked data, audit, outbox and replay records. Exercise the appended migration and replacement paths
with failure injection, compare counts and relationships, verify role denials and critical transaction
races, then restore a pre-cutover backup with old code and roles. Separately test a forward fix after
simulated post-cutover writes and external effects; a pre-cutover restore alone cannot undo those
effects. Reconcile discrepancies and record commands, failures and evidence. Existing databases
require a named owner and separate preservation and recovery review; deployed AWS remains
user-operated. This is a plan, not a completed rehearsal or approval to convert any database.

---

#### 2.2 Legacy tenant isolation during transition

AuctionPro is a single-tenant web app with separate client installations. The existing tenant
boundary remains a required defense, including for tests and any unexpected extra tenant records;
client installations and their credentials and storage must also be isolated from one another.

For tenant-owned tables:

```text
tenant_id is required
foreign keys must include tenant_id where practical
indexes must lead with tenant_id where tenant-scoped access is expected
RLS must be enabled and forced
runtime application roles must not own tables
runtime application roles must not bypass RLS
```

#### 2.3 Current state and immutable history both matter

AuctionPro needs fast current-state reads for bidder and staff UX, and durable historical records for trust, support, exports, and debugging.

Current state lives on tables such as:

```text
lots.current_bid_amount
lots.current_leading_registration_id
lots.bid_count
auction_registrations.current_leading_lot_count
auction_registrations.sold_lot_count
auction_registrations.total_winning_lot_count
auction_registrations.readiness_status
```

History lives in:

```text
bids
bid_attempts
proof_uploads
deposit_reviews
audit_events
email_outbox
exports
```

#### 2.4 Bid placement is a database transaction boundary

The application must not implement the bid engine as many loose SQL calls from the API.

The API handler should authenticate, resolve tenant context, authorize the user, validate request shape, open a transaction, set tenant context, call `place_bid(...)`, then commit or roll back.

The database transaction must lock the relevant rows, validate the bid, mutate state, write audit records, write outbox rows, and return a deterministic result.

#### 2.5 System workers must be deliberately scoped

The existing worker functions support discovery without an already selected tenant context, even
though each installation is intended to have one tenant. Examples:

```text
find due lots to close
claim pending email outbox rows
detect stuck finalizing lots
```

These jobs are allowed, but only through approved, narrowly scoped stored procedures or functions. Worker roles must not receive broad direct access to tenant-owned tables.

---

### 3. Canonical Schema Decisions

#### 3.1 Identity model

AuctionPro uses two Cognito User Pools:

```text
BidderUserPool
StaffUserPool
```

Do not store `cognito_sub` as globally unique by itself. A Cognito `sub` is unique within a user pool, not a complete platform-wide identity key.

Canonical model:

```text
users: platform person/account record
auth_identities: external authentication identities attached to users
```

This allows the same person to later have both bidder and staff identities without corrupting tenant authorization.

#### 3.2 Staff roles

Staff roles are stored on `staff_memberships.role`.

There is no separate `staff_roles` table in the product.

A permissions matrix may be implemented in application code or a later `role_permissions` table if the pilot proves it is needed.

#### 3.3 Winning-lot counts

Winning-lot counts are stored on `auction_registrations`.

Canonical fields:

```text
current_leading_lot_count
sold_lot_count
total_winning_lot_count
max_winning_lot_limit
is_limit_unlimited
```

There is no separate `winning_lot_counts` table in the product.

#### 3.4 Support access

Support/operator access must be explicit and audited.

Authorization for support access may be represented through `support_access_grants`.

Every actual support access event must be written to `audit_events` with action such as:

```text
support.accessed
support.grant_created
support.grant_revoked
```

There is no separate `support_access_logs` table in the product.

#### 3.5 Bid records

The `bids` table stores accepted bids only.

Retained rejected attempts and duplicate submissions live in `bid_attempts` for audit/support/debugging.
Unexpected errors cannot be retained by the transaction that rolls back; any separate persistence
path remains subject to review.

#### 3.6 Bid idempotency

The canonical idempotency boundary is:

```text
tenant_id + auction_id + lot_id + auction_registration_id + idempotency_key
```

Use `auction_registration_id` because bidder readiness and winning-lot limits are auction-specific. Avoid mixing `bidder_id`, `bidder_user_id`, and `registration_id` as interchangeable concepts.

#### 3.7 Reserve scope

Advanced reserve workflows are not part of the product schema.

Default closing behavior:

```text
accepted bid exists -> sold
no accepted bid exists -> passed
withdrawn by staff -> withdrawn
```

Do not add reserve fields until the product rules, bidder-facing UX, audit rules, and close transaction behavior are explicitly updated.

---

### 4. Extensions, Schemas, and Roles

#### 4.1 Required extensions

```sql
create extension if not exists pgcrypto;
create extension if not exists citext;
```

#### 4.2 Recommended schemas

AuctionPro may use `public` only, but separating helper functions is cleaner.

```sql
create schema if not exists app;
```

Suggested convention:

```text
public: tables and business functions
app: helper functions for tenant context, security, and RLS predicates
```

#### 4.3 Database roles

Use separate database roles.

```text
auctionpro_migrator
  owns schema objects
  used only by migrations/CI
  not used by application runtime processes

auctionpro_app
  used by the request-serving API
  does not own tables
  subject to RLS

auctionpro_worker
  used by scheduled workers
  does not receive broad direct table access
  receives EXECUTE on approved worker functions

auctionpro_readonly
  optional future reporting role
```

Runtime roles must not be table owners. Runtime roles must not have `BYPASSRLS`.

#### 4.4 Tenant context helper

Use a helper to avoid errors when tenant context is missing.

```sql
create or replace function app.current_tenant_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.current_tenant_id', true), '')::uuid;
$$;
```

For normal tenant-owned queries, missing tenant context should result in zero visible tenant rows.

Critical functions such as `place_bid(...)` should treat missing tenant context as a programming/configuration error and raise an exception.

---

### 5. Common Columns and Naming Rules

#### 5.1 IDs

Use UUIDs.

```sql
id uuid primary key default gen_random_uuid()
```

Tenant-owned tables should normally use a composite primary key:

```sql
primary key (tenant_id, id)
```

This makes tenant-aware foreign keys natural and prevents accidental cross-tenant references.

#### 5.2 Common timestamps

Most tables should include:

```sql
created_at timestamptz not null default now(),
updated_at timestamptz not null default now()
```

Append-only history tables may omit `updated_at` if rows should not be mutated after creation.

#### 5.3 Naming clarity

Use explicit names where ambiguity matters:

```text
bidder_profile_id -> tenant-specific bidder profile
action_user_id -> global authenticated user
auction_registration_id -> bidder's participation record for one auction
cognito_sub -> provider subject only when paired with user pool ID
```

Do not use `bidder_id` to sometimes mean user, sometimes profile, and sometimes registration.

---

### 6. Status Values

Use PostgreSQL enums or constrained text values. Constrained text is acceptable for the product because it is easier to alter during pilot learning.

Canonical product values:

```text
tenant_status:
  active, suspended, closed

user_status:
  active, suspended, closed

auth_identity_kind:
  bidder, staff, platform_admin

staff_role:
  account_owner, auction_manager, finance_staff, support_operator

staff_membership_status:
  invited, active, disabled, removed

auction_status:
  draft, published, open, closing, closed, archived

lot_status:
  draft, published, open, sold, passed, withdrawn, archived

registration_status:
  pending, awaiting_deposit, awaiting_review, approved, blocked, rejected

proof_status:
  not_required, requested, uploaded, pending_review, verified, rejected, resubmission_requested, superseded

deposit_status:
  not_required, missing, proof_uploaded, pending_review, verified, rejected, resubmission_requested

readiness_status:
  ready, awaiting_deposit, awaiting_review, blocked, rejected, limit_reached, account_issue

bid_attempt_status:
  rejected, duplicate, system_error

email_status:
  pending, processing, sent, failed, retrying, cancelled, bounced, complained

actor_type:
  bidder, staff_user, system, support_operator

support_grant_status:
  active, expired, revoked
```

`not_registered` is derived when no registration row exists; stored registration statuses apply to existing rows.

---

### 7. Platform and Identity Tables

Platform and identity tables are not ordinary tenant-owned business tables. Access to them should be tightly controlled through application authorization and helper functions.

#### 7.1 `tenants` (legacy)

This table and the following tenant-domain and membership structures describe the current model,
not the target. Configuration and access replacements require design and verification before removal.

Represents one auctioneer business using AuctionPro.

```sql
create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  company_name text not null,
  status text not null default 'active',

  logo_object_key text,
  contact_email citext,
  contact_phone text,
  business_address jsonb,
  support_contact jsonb,

  default_auction_terms text,
  default_deposit_instructions text,
  default_payment_instructions text,
  default_pickup_notes text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tenants_slug_format_chk
    check (slug ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'),

  constraint tenants_status_chk
    check (status in ('active', 'suspended', 'closed'))
);
```

Reserved slugs must be blocked by seed data and application validation. Minimum reserved slugs:

```text
app, api, admin, www, support, billing, status, static, assets
```

#### 7.2 `tenant_domains`

Stores AuctionPro-managed tenant hostnames.

```sql
create table tenant_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  hostname citext not null unique,
  domain_type text not null default 'auctionpro_subdomain',
  is_primary boolean not null default true,
  created_at timestamptz not null default now(),

  constraint tenant_domains_domain_type_chk
    check (domain_type in ('auctionpro_subdomain')),

  constraint tenant_domains_hostname_chk
    check (hostname <> '')
);
```

The existing table stores AuctionPro-managed hostnames. Slice 26 extends it with the minimum
verified-domain lifecycle fields required for customer-owned hostnames without exposing direct
tenant-domain table access to the application role.

Tenant resolution should happen through a safe function such as `resolve_tenant_by_host(...)`, not arbitrary table access from application code.

#### 7.3 `users`

Represents a platform user/person record.

```sql
create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  first_name text,
  last_name text,
  phone text,
  status text not null default 'active',
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint users_status_chk
    check (status in ('active', 'suspended', 'closed'))
);
```

A suspended or closed user cannot perform protected actions even if their Cognito JWT is otherwise valid.

#### 7.4 `auth_identities`

Maps external authentication identities to `users`.

```sql
create table auth_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),

  provider text not null default 'cognito',
  cognito_user_pool_id text not null,
  cognito_sub text not null,
  identity_kind text not null,

  email_at_provider citext,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,

  unique (provider, cognito_user_pool_id, cognito_sub),

  constraint auth_identities_provider_chk
    check (provider in ('cognito')),

  constraint auth_identities_kind_chk
    check (identity_kind in ('bidder', 'staff', 'platform_admin'))
);
```

This table aligns the schema with the two-Cognito-pool architecture.

---

### 8. Staff and Support Access Tables

#### 8.1 `staff_memberships`

Represents staff access to a specific tenant.

```sql
create table staff_memberships (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),

  role text not null,
  status text not null default 'invited',

  invited_by_user_id uuid references users(id),
  invited_at timestamptz,
  accepted_at timestamptz,
  disabled_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, user_id),

  constraint staff_memberships_role_chk
    check (role in ('account_owner', 'auction_manager', 'finance_staff', 'support_operator')),

  constraint staff_memberships_status_chk
    check (status in ('invited', 'active', 'disabled', 'removed'))
);
```

Cognito authenticates the staff user. `staff_memberships` authorizes tenant access.

#### 8.2 `support_access_grants`

Represents explicit, time-scoped support/operator access to a tenant.

```sql
create table support_access_grants (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  support_user_id uuid not null references users(id),

  status text not null default 'active',
  reason text not null,
  scope jsonb not null default '{}'::jsonb,

  granted_by_user_id uuid references users(id),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by_user_id uuid references users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),

  constraint support_access_grants_status_chk
    check (status in ('active', 'expired', 'revoked')),

  constraint support_access_grants_time_chk
    check (expires_at is null or expires_at > starts_at)
);
```

Actual support access is logged in `audit_events`, not in a separate support log table.

---

### 9. Auction and Lot Tables

#### 9.1 `auctions`

Represents one timed online auction.

```sql
create table auctions (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  title text not null,
  description text,
  timezone text not null,
  currency char(3) not null default 'CAD',

  preview_starts_at timestamptz,
  bidding_opens_at timestamptz not null,
  bidding_closes_at timestamptz not null,

  status text not null default 'draft',

  deposit_required boolean not null default false,
  deposit_instructions text,
  payment_instructions text,
  pickup_instructions text,
  shipping_notes text,
  terms_and_conditions text,

  soft_close_enabled boolean not null default true,
  soft_close_trigger_seconds integer not null default 120,
  soft_close_extension_seconds integer not null default 120,
  soft_close_max_extensions integer,

  published_at timestamptz,
  closed_at timestamptz,
  archived_at timestamptz,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, id),

  constraint auctions_status_chk
    check (status in ('draft', 'published', 'open', 'closing', 'closed', 'archived')),

  constraint auctions_time_chk
    check (bidding_closes_at > bidding_opens_at),

  constraint auctions_soft_close_chk
    check (
      soft_close_trigger_seconds >= 0
      and soft_close_extension_seconds >= 0
      and (soft_close_max_extensions is null or soft_close_max_extensions >= 0)
    )
);
```

#### 9.2 `lots`

Represents an item, group of items, or sale unit.

```sql
create table lots (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,

  lot_number text not null,
  title text not null,
  description text,
  category text,

  opening_bid_amount numeric(12,2) not null,
  minimum_bid_increment numeric(12,2) not null,

  current_bid_amount numeric(12,2),
  current_leading_bidder_profile_id uuid,
  current_leading_auction_registration_id uuid,
  bid_count integer not null default 0,

  scheduled_close_at timestamptz not null,
  effective_close_at timestamptz not null,
  soft_close_extension_count integer not null default 0,

  status text not null default 'draft',

  final_winner_bidder_profile_id uuid,
  final_winner_auction_registration_id uuid,
  final_sale_amount numeric(12,2),
  finalized_at timestamptz,

  withdrawn_reason text,
  passed_reason text,

  created_by_user_id uuid references users(id),
  updated_by_user_id uuid references users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),
  unique (tenant_id, auction_id, lot_number),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  constraint lots_status_chk
    check (status in ('draft', 'published', 'open', 'sold', 'passed', 'withdrawn', 'archived')),

  constraint lots_amount_chk
    check (
      opening_bid_amount >= 0
      and minimum_bid_increment > 0
      and (current_bid_amount is null or current_bid_amount >= opening_bid_amount)
    ),

  constraint lots_close_chk
    check (effective_close_at >= scheduled_close_at),

  constraint lots_bid_count_chk
    check (bid_count >= 0)
);
```

Foreign keys from `lots.current_leading_auction_registration_id` and final-winner fields should be added after `auction_registrations` exists.

#### 9.3 `lot_images`

```sql
create table lot_images (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,

  object_key text not null,
  display_order integer not null default 0,
  alt_text text,
  is_primary boolean not null default false,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id)
);
```

---

### 10. Bidder and Registration Tables

#### 10.1 `bidder_profiles`

Represents a bidder profile inside one tenant.

```sql
create table bidder_profiles (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  user_id uuid not null references users(id),

  first_name text not null,
  last_name text not null,
  email citext not null,
  phone text,
  country text,
  address jsonb,

  status text not null default 'active',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, user_id),

  constraint bidder_profiles_status_chk
    check (status in ('active', 'suspended', 'closed'))
);
```

A bidder profile does not grant permission to bid. Bidders must register for each auction.

#### 10.2 `auction_registrations`

Represents one bidder profile's permission state for one auction.

```sql
create table auction_registrations (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  bidder_profile_id uuid not null,
  user_id uuid not null references users(id),

  registration_status text not null default 'pending',
  accepted_terms_at timestamptz,

  proof_status text not null default 'not_required',
  deposit_status text not null default 'not_required',

  verified_deposit_amount numeric(12,2),
  verified_deposit_currency char(3),

  max_winning_lot_limit integer,
  is_limit_unlimited boolean not null default false,

  current_leading_lot_count integer not null default 0,
  sold_lot_count integer not null default 0,
  total_winning_lot_count integer not null default 0,

  manual_blocked boolean not null default false,
  manual_block_reason text,
  manual_blocked_at timestamptz,
  manual_blocked_by_user_id uuid references users(id),

  readiness_status text not null default 'awaiting_review',
  readiness_blockers text[] not null default '{}',

  staff_notes text,
  reviewed_by_user_id uuid references users(id),
  reviewed_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),
  unique (tenant_id, auction_id, bidder_profile_id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  constraint auction_registrations_status_chk
    check (registration_status in ('pending', 'awaiting_deposit', 'awaiting_review', 'approved', 'blocked', 'rejected')),

  constraint auction_registrations_proof_status_chk
    check (proof_status in ('not_required', 'requested', 'uploaded', 'pending_review', 'verified', 'rejected', 'resubmission_requested', 'superseded')),

  constraint auction_registrations_deposit_status_chk
    check (deposit_status in ('not_required', 'missing', 'proof_uploaded', 'pending_review', 'verified', 'rejected', 'resubmission_requested')),

  constraint auction_registrations_readiness_chk
    check (readiness_status in ('ready', 'awaiting_deposit', 'awaiting_review', 'blocked', 'rejected', 'limit_reached', 'account_issue')),

  constraint auction_registrations_limit_chk
    check (max_winning_lot_limit is null or max_winning_lot_limit >= 0),

  constraint auction_registrations_counts_chk
    check (
      current_leading_lot_count >= 0
      and sold_lot_count >= 0
      and total_winning_lot_count = current_leading_lot_count + sold_lot_count
    )
);
```

Limit semantics:

```text
max_winning_lot_limit = 0 -> bidder cannot bid
max_winning_lot_limit > 0 -> bidder may lead/win up to that count
is_limit_unlimited = true -> counts are tracked but do not block bidding
```

A bidder is eligible to bid only when the full registration/readiness/deposit/account state allows it.

#### 10.3 Post-registration constraints on `lots`

After `auction_registrations` exists, add constraints linking current and final leader fields.

```sql
alter table lots
  add constraint lots_current_leading_registration_fk
  foreign key (tenant_id, auction_id, current_leading_auction_registration_id)
  references auction_registrations(tenant_id, auction_id, id);

alter table lots
  add constraint lots_final_winner_registration_fk
  foreign key (tenant_id, auction_id, final_winner_auction_registration_id)
  references auction_registrations(tenant_id, auction_id, id);

alter table lots
  add constraint lots_current_leading_bidder_profile_fk
  foreign key (tenant_id, current_leading_bidder_profile_id)
  references bidder_profiles(tenant_id, id);

alter table lots
  add constraint lots_final_winner_bidder_profile_fk
  foreign key (tenant_id, final_winner_bidder_profile_id)
  references bidder_profiles(tenant_id, id);
```

---

### 11. Proof-of-Payment and Deposit Review Tables

#### 11.1 `proof_uploads`

Stores metadata for proof files in S3. It does not store the file bytes.

```sql
create table proof_uploads (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  auction_registration_id uuid not null,
  bidder_profile_id uuid not null,

  s3_bucket text not null,
  s3_object_key text not null,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  checksum_sha256 text,

  status text not null default 'uploaded',

  uploaded_by_user_id uuid references users(id),
  uploaded_at timestamptz not null default now(),

  superseded_by_proof_upload_id uuid,
  superseded_at timestamptz,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  constraint proof_uploads_status_chk
    check (status in ('uploaded', 'pending_review', 'verified', 'rejected', 'resubmission_requested', 'superseded')),

  constraint proof_uploads_size_chk
    check (file_size_bytes is null or file_size_bytes >= 0)
);
```

Rules:

```text
Uploading proof does not verify a deposit.
Rejected and superseded proof records remain historical.
Replacement proof must not erase old proof records.
Staff viewing proof must be audited when required.
```

#### 11.2 `deposit_reviews`

Records staff decisions about proof/deposit status.

```sql
create table deposit_reviews (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  auction_registration_id uuid not null,
  bidder_profile_id uuid not null,
  proof_upload_id uuid,

  decision text not null,
  verified_amount numeric(12,2),
  verified_currency char(3),
  payment_reference text,
  payment_date date,
  review_notes text,

  reviewed_by_user_id uuid not null references users(id),
  reviewed_at timestamptz not null default now(),

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, proof_upload_id)
    references proof_uploads(tenant_id, auction_id, id),

  constraint deposit_reviews_decision_chk
    check (decision in ('verified', 'rejected', 'resubmission_requested'))
);
```

Deposit review updates current registration state and writes an immutable review record.

---

### 12. Bidding Tables

#### 12.1 `bids`

Permanent accepted bid history.

```sql
create table bids (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  bidder_profile_id uuid not null,
  auction_registration_id uuid not null,
  bidder_user_id uuid not null references users(id),

  amount numeric(12,2) not null,
  currency char(3) not null,

  previous_bid_amount numeric(12,2),
  resulting_bid_amount numeric(12,2) not null,

  previous_leading_auction_registration_id uuid,
  resulting_leading_auction_registration_id uuid not null,

  idempotency_key text not null,

  submitted_at timestamptz not null default now(),
  accepted_at timestamptz not null default now(),

  became_leading_bid boolean not null default true,
  triggered_soft_close boolean not null default false,
  previous_effective_close_at timestamptz,
  resulting_effective_close_at timestamptz,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, bidder_profile_id)
    references bidder_profiles(tenant_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  unique (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key),

  constraint bids_amount_chk
    check (amount > 0 and resulting_bid_amount > 0)
);
```

`bids` contains accepted bids only. Do not insert rejected attempts into this table.

#### 12.2 `bid_attempts`

Records rejected, duplicate, or system-error attempts where retained.

```sql
create table bid_attempts (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  bidder_profile_id uuid,
  auction_registration_id uuid,
  bidder_user_id uuid references users(id),

  attempted_amount numeric(12,2),
  currency char(3),
  status text not null,
  rejection_reason text,
  idempotency_key text,
  request_metadata jsonb,

  submitted_at timestamptz not null default now(),

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id)
    references auctions(tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  constraint bid_attempts_status_chk
    check (status in ('rejected', 'duplicate', 'system_error'))
);
```

Common rejection reasons:

```text
INVALID_AMOUNT
INVALID_CURRENCY_PRECISION
MISSING_IDEMPOTENCY_KEY
INVALID_IDEMPOTENCY_KEY
BIDDER_ACCOUNT_NOT_ACTIVE
BIDDER_NOT_REGISTERED
TERMS_NOT_ACCEPTED
REGISTRATION_PENDING
REGISTRATION_REJECTED
BIDDER_BLOCKED
DEPOSIT_REQUIRED
DEPOSIT_NOT_VERIFIED
PROOF_PENDING_REVIEW
PROOF_REJECTED
LIMIT_ZERO
LIMIT_REACHED
AUCTION_NOT_OPEN
LOT_NOT_OPEN
LOT_CLOSED
LOT_WITHDRAWN
BID_TOO_LOW
DUPLICATE_BID_REQUEST
SYSTEM_ERROR
```

#### 12.3 `bid_idempotency_keys`

**Tenant-free target:** The bid request record has no expiry-date column or expiry constraint.
Use the unique boundary `(auction_id, lot_id, auction_registration_id, idempotency_key)` and retain
the original request comparison data and committed result permanently. The bid function and schema
must change together: the current function explicitly inserts `expires_at`. Verify accepted and
rejected replay, conflicting and concurrent requests, rollback and existing authorization against a
disposable PostgreSQL database before treating the migration as complete.

Proposed dedupe and replay records for bid requests. The product owner approved permanent retention
without expiry on 2026-11-26. The historical tenant-scoped SQL below describes the legacy schema,
including its required expiry; it is not the tenant-free target. The new schema must remove or make
expiry non-operative, use the four-part tenant-free boundary, and preserve request comparison and
original results. Concurrent claims remain [open for review](bid-transaction.md#idempotency-retention-and-late-retries).

```sql
create table bid_idempotency_keys (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null,
  auction_id uuid not null,
  lot_id uuid not null,
  auction_registration_id uuid not null,
  idempotency_key text not null,

  bid_id uuid,
  bid_attempt_id uuid,
  result_status text not null,
  response_payload jsonb not null,

  created_at timestamptz not null default now(),
  expires_at timestamptz not null,

  primary key (tenant_id, id),

  foreign key (tenant_id, auction_id, lot_id)
    references lots(tenant_id, auction_id, id),

  foreign key (tenant_id, auction_id, auction_registration_id)
    references auction_registrations(tenant_id, auction_id, id),

  unique (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key),

  constraint bid_idempotency_result_chk
    check (result_status in ('accepted', 'rejected', 'duplicate', 'system_error')),

  constraint bid_idempotency_expiry_chk
    check (expires_at > created_at)
);
```

Do not routinely expire or clean up committed request records. Accepted bids, retained attempts and
audit events remain separate records.

---

### 13. Winning-Lot Count Model

Use `auction_registrations` as the current count source.

Definitions:

```text
current_leading_lot_count:
  open lots where this registration is current leader

sold_lot_count:
  closed sold lots won by this registration

total_winning_lot_count:
  current_leading_lot_count + sold_lot_count
```

Counting rules:

```text
Open lots where bidder is current leader count.
Sold lots won by bidder count.
Passed lots do not count.
Withdrawn lots do not count.
Same-bidder self-raise does not increase count.
Outbid bidder loses the current-leading count.
New leading bidder gains the current-leading count.
When a lot closes sold, current-leading decreases and sold increases for the winner.
When staff withdraw a lot, affected counts must be recalculated.
When staff lower a limit below the current count, readiness becomes limit_reached.
```

`total_winning_lot_count` should be updated inside the same bid/close transaction that changes the underlying count.

---

### 14. Email Outbox

Email sending must not occur inside bid or close transactions. Critical transactions insert durable outbox rows. A worker sends email later.

```sql
create table email_outbox (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  auction_id uuid,
  lot_id uuid,
  bidder_profile_id uuid,
  auction_registration_id uuid,

  recipient_email citext not null,
  template_key text not null,
  payload jsonb not null,

  status text not null default 'pending',
  retry_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),

  processing_started_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz,
  last_error text,

  dedupe_key text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  primary key (tenant_id, id),
  unique (tenant_id, dedupe_key),

  constraint email_outbox_status_chk
    check (status in ('pending', 'processing', 'sent', 'failed', 'retrying', 'cancelled', 'bounced', 'complained')),

  constraint email_outbox_retry_chk
    check (retry_count >= 0)
);
```

The worker must claim email rows through an approved function such as `claim_email_outbox_batch(...)`.

---

### 15. Audit Events

Audit history is required for trust, support, operational accountability, exports, and staff visibility.

```sql
create table audit_events (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  auction_id uuid,
  lot_id uuid,
  bidder_profile_id uuid,
  auction_registration_id uuid,

  actor_type text not null,
  actor_user_id uuid references users(id),
  actor_label text,

  action text not null,
  before_state jsonb,
  after_state jsonb,
  reason text,
  metadata jsonb,

  request_id text,
  ip_address inet,
  user_agent text,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  constraint audit_events_actor_type_chk
    check (actor_type in ('bidder', 'staff_user', 'system', 'support_operator'))
);
```

Recommended actions:

```text
tenant.created
staff.invited
staff.accepted
staff.role_changed
support.grant_created
support.grant_revoked
support.accessed
auction.created
auction.published
auction.opened
auction.closing
auction.closed
lot.created
lot.edited
lot.withdrawn
bidder.registered
proof.uploaded
proof.viewed
proof.reviewed
deposit.verified
bidder.approved
bidder.rejected
bidder.blocked
bidder.unblocked
limit.changed
bid.accepted
bid.rejected
lot.sold
lot.passed
email.queued
email.sent
email.failed
export.generated
```

Audit records should be append-only by application behavior and permissions. Trigger-level immutability may be added before high-volume production use.

---

### 16. Exports

```sql
create table exports (
  id uuid default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),

  auction_id uuid,
  export_type text not null,
  status text not null default 'pending',

  requested_by_user_id uuid references users(id),
  s3_bucket text,
  s3_object_key text,

  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  error_message text,

  created_at timestamptz not null default now(),

  primary key (tenant_id, id),

  constraint exports_status_chk
    check (status in ('pending', 'processing', 'completed', 'failed', 'cancelled'))
);
```

The following historical product export candidates are retained for design context. Their scope,
implementation and first-release inclusion require a separate decision; they do not define the
deferred client data export or retention policy:

```text
registered bidders
approved bidders
blocked bidders
proof/deposit status
bidder limits
winning-lot counts
sold lots
passed lots
winning bidders
accepted bid history
audit history
invoice-ready auction summary
```

---

### 17. RLS Design

#### 17.1 Tables requiring RLS

Every tenant-owned table must have RLS enabled and forced.

Tenant-owned product tables:

```text
staff_memberships
support_access_grants
auctions
lots
lot_images
bidder_profiles
auction_registrations
proof_uploads
deposit_reviews
bids
bid_attempts
bid_idempotency_keys
email_outbox
audit_events
exports
```

Platform/identity tables are not ordinary tenant business tables and should be protected through grants and helper functions:

```text
tenants
tenant_domains
users
auth_identities
```

#### 17.2 Tenant isolation policy pattern (legacy)

This pattern protects the current implementation. Target resource-level policies and grants must
protect staff and bidder access without tenant context before these controls are removed.

For each tenant-owned table:

```sql
alter table <table_name> enable row level security;
alter table <table_name> force row level security;

create policy <table_name>_tenant_isolation
on <table_name>
using (
  tenant_id = app.current_tenant_id()
)
with check (
  tenant_id = app.current_tenant_id()
);
```

If `app.current_tenant_id` is missing, normal tenant-owned queries should see no rows.

#### 17.3 Application transaction pattern

Every tenant-owned business transaction must set tenant context with `SET LOCAL`.

```sql
begin;

set local app.current_tenant_id = $tenant_id;
set local app.current_actor_user_id = $user_id;
set local app.current_actor_type = 'staff_user';
set local app.current_request_id = $request_id;

-- tenant-scoped query or function call

commit;
```

Use `SET LOCAL`, not session-level `SET`, to avoid tenant context leakage through connection pooling.

#### 17.4 Staff app tenant context

Requests to `app.auction-pro.io` must not infer tenant from the host. They must resolve tenant from explicit route/context, then authorize active staff membership or support access.

Valid pattern:

```text
JWT -> staff user
route/context -> tenant
Postgres -> active staff_membership or support_access_grant
transaction -> SET LOCAL app.current_tenant_id
```

#### 17.5 Support access pattern

Support access must:

```text
require platform/staff identity
require explicit grant or approved support path
select a tenant context
write audit_events support.accessed
then run under that tenant context
```

Do not create a casual global support query path in the application runtime role.

#### 17.6 Worker RLS pattern

Existing scheduled workers can discover records without a selected tenant context. They must use
approved worker functions; a single-tenant deployment does not grant broad table access.

Examples:

```text
reviewed close discovery and per-lot interfaces (selection remains open)
claim_email_outbox_batch(p_limit, p_request_id)
find_stuck_finalizing_lots(p_limit, p_request_id)
```

Rules:

```text
worker process uses auctionpro_worker role
auctionpro_worker does not receive broad direct table DML grants
worker role receives EXECUTE only on approved functions
functions return narrow summaries or claimed work items
functions set tenant context internally before mutating tenant-owned rows
functions write audit events where product state changes
functions must not expose arbitrary cross-tenant data
```

Avoid blanket RLS bypass policies such as “if actor_type = system, allow all rows.” That pattern is too easy to misuse from request handlers.

---

### 18. Bid Transaction Function Boundary

The detailed bid algorithm belongs in the `place_bid(...)` transaction specification. This schema document defines the database boundary it must use.

Recommended signature:

```sql
create function place_bid(
  p_auction_id uuid,
  p_lot_id uuid,
  p_bidder_user_id uuid,
  p_amount numeric,
  p_idempotency_key text,
  p_request_id text,
  p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql;
```

The function must be called inside a transaction after tenant context has been set.

Minimum safeguards:

```text
reject missing tenant context as a system error
validate idempotency key
lock lot row
resolve bidder profile and auction registration
use deterministic registration locks
use bidder-registration advisory lock for cross-lot limit safety
validate auction status
validate lot status
validate effective close time
validate registration/readiness/deposit/account state
validate winning-lot limit before accepting
validate bid amount
insert accepted bid or retained rejected attempt
update lot current state
update affected registration counts
apply soft close only for accepted bids
insert audit_events
insert email_outbox rows where needed
store idempotency result
return deterministic JSON
```

Recommended advisory lock for bidder registration safety:

```sql
select pg_advisory_xact_lock(hashtextextended(v_auction_registration_id::text, 0));
```

This prevents a bidder from using simultaneous bids on different lots to exceed their winning-lot limit.

---

### 19. Lot Closing and Derived Finalizing State

`FINALIZING` is not stored in `lots.status`.

Stored lot statuses:

```text
draft, published, open, sold, passed, withdrawn, archived
```

The read API derives finalizing when:

```text
lots.status = 'open'
server_now >= lots.effective_close_at
```

Returned display state:

```json
{
  "storedStatus": "open",
  "displayStatus": "finalizing",
  "canAcceptBids": false
}
```

The close worker persists final outcomes.

Default product close behavior:

```text
open due lot with accepted bid -> sold
open due lot with no accepted bid -> passed
withdrawn lot -> remains withdrawn
```

The close worker must update winner/final amount, affected counts/readiness, audit events, email outbox rows, and auction status in a safe transaction.

---

### 20. Critical Indexes

#### 20.1 Tenant and identity lookup

```sql
create unique index tenants_slug_idx
on tenants (slug);

create unique index tenant_domains_hostname_idx
on tenant_domains (hostname);

create unique index auth_identities_provider_subject_idx
on auth_identities (provider, cognito_user_pool_id, cognito_sub);
```

#### 20.2 Staff/support

```sql
create index staff_memberships_user_idx
on staff_memberships (user_id, status);

create index staff_memberships_tenant_role_idx
on staff_memberships (tenant_id, role, status);

create index support_access_grants_user_idx
on support_access_grants (support_user_id, status, expires_at);
```

#### 20.3 Auctions

```sql
create index auctions_tenant_status_idx
on auctions (tenant_id, status);

create index auctions_tenant_dates_idx
on auctions (tenant_id, bidding_opens_at, bidding_closes_at);
```

#### 20.4 Lots

```sql
create index lots_auction_status_idx
on lots (tenant_id, auction_id, status);

create index lots_due_close_idx
on lots (tenant_id, status, effective_close_at)
where status = 'open';

create index lots_current_leader_idx
on lots (tenant_id, auction_id, current_leading_auction_registration_id)
where current_leading_auction_registration_id is not null;
```

#### 20.5 Registrations

```sql
create index registrations_auction_status_idx
on auction_registrations (tenant_id, auction_id, registration_status);

create index registrations_readiness_idx
on auction_registrations (tenant_id, auction_id, readiness_status);

create index registrations_bidder_idx
on auction_registrations (tenant_id, bidder_profile_id);

create index registrations_user_idx
on auction_registrations (user_id);
```

#### 20.6 Bids and attempts

```sql
create index bids_lot_time_idx
on bids (tenant_id, lot_id, accepted_at desc);

create index bids_auction_registration_idx
on bids (tenant_id, auction_id, auction_registration_id);

create unique index bids_idempotency_idx
on bids (tenant_id, auction_id, lot_id, auction_registration_id, idempotency_key);

create index bid_attempts_lot_time_idx
on bid_attempts (tenant_id, lot_id, submitted_at desc);
```

#### 20.7 Proof/deposit

```sql
create index proof_uploads_review_idx
on proof_uploads (tenant_id, auction_id, status, uploaded_at);

create index deposit_reviews_registration_idx
on deposit_reviews (tenant_id, auction_registration_id, reviewed_at desc);
```

#### 20.8 Audit

```sql
create index audit_events_tenant_time_idx
on audit_events (tenant_id, created_at desc);

create index audit_events_auction_time_idx
on audit_events (tenant_id, auction_id, created_at desc);

create index audit_events_lot_time_idx
on audit_events (tenant_id, lot_id, created_at desc);

create index audit_events_bidder_time_idx
on audit_events (tenant_id, bidder_profile_id, created_at desc);
```

#### 20.9 Email worker and exports

```sql
create index email_outbox_worker_idx
on email_outbox (status, next_attempt_at, created_at);

create index exports_tenant_status_idx
on exports (tenant_id, status, created_at);
```

---

### 21. Migration Order

Recommended migration sequence:

```text
001_extensions_and_schemas
002_roles_and_permissions
003_helper_functions
004_platform_tables_tenants_domains_users_auth
005_staff_memberships_and_support_grants
006_auctions
007_lots
008_bidder_profiles
009_auction_registrations
010_lot_registration_foreign_keys
011_lot_images
012_proof_uploads_and_deposit_reviews
013_bids_and_bid_attempts
014_bid_idempotency_keys
015_email_outbox
016_audit_events
017_exports
018_indexes
019_rls_policies
020_safe_tenant_resolution_functions
021_place_bid_function
022_close_lot_and_close_due_lots_functions
023_email_worker_claim_functions
024_cleanup_functions
025_seed_reserved_slugs
026_rls_and_cross_tenant_test_fixtures
```

RLS must be enabled before production data exists.

---

### 22. Automated Test Requirements

#### 22.1 RLS isolation tests

Add tests proving:

```text
tenant A cannot select tenant B auctions
tenant A cannot select tenant B lots
tenant A cannot select tenant B bidder profiles
tenant A cannot select tenant B registrations
tenant A cannot select tenant B proof uploads
tenant A cannot select tenant B bids
tenant A cannot insert rows with tenant B tenant_id
tenant A cannot update rows to tenant B tenant_id
tenant A cannot create cross-tenant foreign key references
missing tenant context returns no tenant-owned rows
support access requires explicit grant and audit event
```

#### 22.2 Bid correctness tests

Add tests proving:

```text
duplicate idempotency key does not create duplicate accepted bid
bid below next required amount is rejected
bid after effective close time is rejected
rejected bids do not trigger soft close
same-bidder self-raise does not increase winning-lot count
outbid bidder count decreases
new leader count increases
simultaneous bids on different lots cannot exceed bidder limit
lot cannot have two current leading registrations
accepted bid writes audit event
accepted bid writes outbox rows where required
```

#### 22.3 Worker tests

Add tests proving:

```text
close worker closes due lots only once
close worker marks sold when accepted bid exists
close worker marks passed when no accepted bid exists
close worker updates winning-lot counts correctly
close worker writes audit events
email worker claims rows without double-processing
worker role cannot perform arbitrary tenant table queries
permanent idempotency records support replay without duplicating bids or effects
```

---

### 23. Deferred Schema Items

The following are intentionally deferred:

```text
separate staff_roles table
separate winning_lot_counts table
separate support_access_logs table
reserve-price enforcement
automatic payment capture
invoicing/payment ledger
consignor portal
seller settlement workflow
shipping automation
OpenSearch/search index
analytics warehouse
customer-facing AI assistant
```

Do not add these tables during the current delivery phase implementation unless the product specification and ADR are deliberately updated.

---

### 24. Final Recommendation

Proceed with this schema direction.

The most important engineering requirements are:

```text
keep tenant_id on every tenant-owned table
use composite tenant-aware foreign keys
use auth_identities for two Cognito User Pools
store staff roles on staff_memberships
store winning-lot counts on auction_registrations
store support access events in audit_events
make bids accepted-only history
store rejected/duplicate attempts in bid_attempts
use tenant + auction + lot + auction_registration + idempotency key
use RLS from day one
use SET LOCAL inside every tenant-owned transaction
use approved worker functions for cross-tenant background jobs
write audit and email outbox records inside critical transactions
keep FINALIZING derived, not stored
```

This database design supports AuctionPro's product without overbuilding. It protects tenant data, keeps bid placement transactionally safe, supports deposit-backed bidder limits, gives staff the audit trail they need, and leaves clean expansion paths for future post-sale, reporting, real-time, and integration modules.


