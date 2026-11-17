# AuctionPro Architecture

This document consolidates the deployment direction, proposed SSE design, database and isolation design, auction engine rules, and bid and close transaction specifications. The detailed sections are the reference points for their respective subjects: database and isolation, product behavior, and bid and close transactions. The roadmap owns current work and verification status. Consolidation does not imply implementation, approval, or reconciliation of existing differences.

## How to use this document

Start with the deployment direction and the document map below, then use the relevant detailed
section for the question at hand. This document describes requirements and proposed designs; it is
not evidence that a feature is implemented or accepted. The [roadmap](../roadmap/roadmap.md) owns
task order, implementation status, evidence and release checks. `AGENTS.md` contains the applicable
review and execution constraints.

The detailed specifications have not been newly reviewed or reconciled as part of consolidation.
Where sections differ, do not silently choose an interpretation: record the conflict and obtain the
applicable review. SQL, queries and pseudocode in the detailed sections illustrate the accompanying
rules; their presence does not establish that they are safe, implemented or approved for deployment.

## Status and precedence

| Material | How to use it |
| --- | --- |
| Agreed deployment direction | The single-instance direction records the user’s agreement to the high-level topology; its detailed design and production use still require review. |
| Detailed database, engine and transaction sections | Reference specifications for their named subjects, subject to unresolved differences and applicable human review. Their inclusion or use of “canonical” does not establish that every detail was separately approved or reconciled. |
| SSE live-update direction | SSE hints, HTTP snapshots and ordered delivery checkpoints are agreed directions; the detailed protocol, implementation and verification require review. Other explicitly identified proposals remain candidates for review. |
| SQL, queries, pseudocode and examples | Illustrations of the accompanying design, not proof of correctness, implementation or deployment approval. |
| Roadmap and linked evidence | Source for task order, observed implementation and verification status, and release checks; completion is not release acceptance. |

The document map identifies the reference section for each subject, not a blanket approval or a
rule for silently resolving contradictions. The agreed deployment direction supersedes the former
ADR-001 topology only as described in that direction; it does not remove the other safeguards.
`AGENTS.md` supplies the project’s execution and review constraints. When requirements or detailed
sections conflict, preserve the conflict, obtain the applicable human review and record the decision
before changing the affected behavior. Do not infer approval from existing code, an example, or a
section title.

### Known unresolved specification questions

- **Bid decision time implementation:** The user agreed to the decision-time rule in the bid
  transaction section. Existing `now()` examples use transaction-start time and do not implement
  that rule. Locking, applicable deadlines, implementation and verification still require review.
- **Close-worker implementation details:** The operating model in section 6 is agreed. Its narrow
  selection interface and permissions, end-to-end lock order, deadline handling and implementation
  details still require review and verification. Older batch examples do not establish separate
  commits and are not the agreed design.
- **Live-update freshness:** An open SSE connection or heartbeat does not prove event delivery.
  The agreed checkpoint direction needs a reviewed protocol, bounded delivery and verification.
- **Idempotent bid responses:** Stored response fields called current bid and next required amount
  may describe the original decision rather than the current lot. Their meaning and the UI snapshot
  recovery contract need review.
- **Auction status and soft close implementation:** The product decisions below are agreed; review
  transition concurrency, extension configuration and implementation against them. Existing code
  and illustrative SQL are not evidence of compliance.
- **Registration state:** The illustrative bid skeleton reads registration state before locking;
  it must not be used to evaluate limits without re-reading the relevant state under the reviewed
  locks.
- **System errors:** Retaining a `SYSTEM_ERROR` attempt conflicts with rollback if written in the
  failed transaction. Review operational reporting and any separate persistence path.
- **Operational examples:** Older worker reporting references must be reconciled with the agreed
  host-based deployment direction and its unresolved monitoring design.

This list identifies known questions, not a complete audit or an approval of the remaining text.

## Contents and document map

| Section | Purpose | Status and review boundary |
| --- | --- | --- |
| [Single-instance deployment direction](#architecture-single-instance-client-deployment-direction) | Client topology, operations, recovery and release gates. | High-level direction agreed; infrastructure, security and operational details need review. |
| [SSE live-update design](#architecture-sse-live-update-design-for-review) | Proposed refresh hints, snapshots and failure recovery. | Proposed for review; implementation and verification remain open. |
| [Database schema and RLS](#auctionpro-database-schema-and-rls-design) | Intended schema, isolation and worker boundaries. | Proposed detailed design; governs schema and isolation subject to reconciliation and review. |
| [Native auction engine rules](#auctionpro-native-auction-engine-rules) | Intended product behavior and auction rules. | Intended product-rule authority; detailed rules have not been newly reviewed or reconciled. |
| [Bid placement transaction](#auctionpro-place_bid-transaction-specification) | Bid decision, locking, idempotency and side effects. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |
| [Lot closing transaction](#auctionpro-lot-closing-transaction-specification) | Close-worker and final outcome behavior. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |

The map describes intended authority by subject; it does not resolve conflicts or grant approval to
change high-risk areas. Known review questions include bid decision implementation, batch and lock scope,
live-update delivery health and the meaning of stored idempotent responses.

## Architecture: single-instance client deployment direction

Status: architecture direction agreed by the user, 2026-11-14. Detailed infrastructure, security
and operational reviews remain required before
implementation. This decision is not approval to deploy or a production-readiness claim. The former integration proposal is not an implementation of this design.

### Decision and historical context

AuctionPro is a single-tenant auction web app. The user agreed on a provider-operated EC2 instance
and separate PostgreSQL database per client, with one tenant provisioned in each installation.
This replaces the former ADR-001 deployment topology (CloudFront/S3, API Gateway, Lambda, RDS,
RDS Proxy and EventBridge scheduling) for these installations only, including its prohibition on
separate client databases. It does not authorize removing tenant isolation. The former ADR's
product, authentication, transaction, RLS, audit, privacy, observability and scope requirements
remain applicable in AGENTS.md and the relevant canonical specifications. Its topology is not an
approved deployment plan for this repository. The production WAF and edge-security posture remains
unresolved; it must be addressed in infrastructure and security review.

### Product and ownership

AuctionPro is operated by its provider for each client, with a separate EC2 instance and database
per client in the provider's AWS account. AWS Marketplace distribution and customer-operated AMIs
are not part of this direction. The client uses the application for its own staff, bidders,
auctions and lots. Provider-operated customer data and support access require explicit policy,
authorization, audit, contractual and privacy decisions before real data is accepted.

Each client will have its own domain or subdomain, including both provider-controlled subdomains
and client-owned domains. The exact domain onboarding, DNS, certificate and trusted-host
arrangements remain open for review. The provider will personally provide support. Clients should
be able to export their data, but the export design and subsequent retention are deferred.

The deployment is single-customer, not a rewrite of the product into a new database model. Keep
tenant IDs, RLS, tenant-aware keys, application authorization, audit and the existing transaction
boundaries. Provision one tenant per installation and simplify tenant selection only after its
identity, membership and host-resolution design is reviewed. Isolation between customers must also
be enforced through separately scoped infrastructure, credentials, access and data storage; a
separate EC2 instance alone is not a complete isolation boundary.

### Deployment topology

Each installation has one public-facing EC2 instance running Docker containers for the reverse proxy,
Node HTTP API, PostgreSQL, and close and email workers. Serve the separate staff
and bidder builds from the containerized proxy over HTTPS with explicitly configured domains. Persist PostgreSQL on a dedicated
encrypted EBS volume, separate from container filesystems. Publish only the reverse proxy ports;
database and API ports are not internet-accessible. Restrict administrative access and use Systems
Manager or another reviewed path. The instance has outbound access to only the services it needs.

Continue using Cognito for staff and bidder identity, private S3 for proof documents, and SES for
outbox email, subject to a reviewed per-client resource and IAM design. A separate private S3
backup location stores database backups and WAL. Decide per-client versus shared identity, DNS,
email and other AWS resources explicitly; independently enforce access, lifecycle, quotas and
cost attribution. Do not use shared pools or buckets merely for convenience without a reviewed
isolation and recovery model. Review instance profile and container access to instance metadata:
an instance role is not a per-container security boundary. Supply credentials securely and never
embed them in images, logs, repositories or public configuration.

The proposed network does not assume a NAT gateway, interface endpoints, RDS Proxy or API Gateway.
Verify outbound service access, DNS, tenant host trust, TLS, Cognito callbacks, CORS, S3 presigning
and SES for the actual design. SSE is the selected live-update transport, with HTTP snapshots on
initial load, hints, reconnect and explicit recovery; periodic client polling and WebSockets are not
part of the target design. Scheduled server-side workers remain necessary. Review and verify authorization, disconnect behavior, delivery health and
bounded handling of undelivered events before relying on SSE. PostgreSQL remains the source of truth.

### Correctness and worker operation

The HTTP server must use existing request authentication and authorization paths. Preserve
`place_bid(...)`, bid idempotency and locking, effective-close enforcement, close transactions,
RLS context, audit and the email outbox. App, migrator and worker roles remain distinct; app and
worker roles must not own tables or bypass RLS. Never expose PostgreSQL publicly or place bid/close
decisions in the proxy, scheduler or application handler.

The existing worker entry points need reviewed non-Lambda scheduling adapters. Preserve the close
worker's specified one-minute cadence unless separately reviewed; define single-run/overlap behavior, startup and shutdown, retries, bounded work, restart behavior,
monitoring and role-specific credentials; do not assume Lambda handlers can be scheduled as-is.
An unavailable close worker must not allow late bids, and overdue open lots must be visible as
finalizing. Email failure must leave committed auction state intact and produce a visible backlog.
Settlement remains paused and is not included. Keep a reviewed list of integrations and their
fallback behavior; unresolved SES 403 is not evidence of successful email delivery.

### Recovery and operations

Use encrypted, PostgreSQL-aware base backups and continuous WAL archiving to a private off-instance
location, with retention and access controls per client. Define and monitor archive freshness,
backup success, disk usage and restore readiness; never treat a container restart or an unverified
live EBS snapshot as a database backup. Rehearse a complete restore on a replacement instance,
including roles, RLS, audit and bid/close checks, before any real auction. A base backup plus WAL
requires an unbroken archive; test the entire recovery chain.

The previous discussion suggested a 15-minute data-loss target and four-hour recovery target.
These are **unapproved planning candidates**, not measured capabilities or promises. Select and
document targets, retention, incident ownership and a client communication and auction-suspension
procedure. An instance/AZ/volume failure can interrupt auctions and lose bids after the last
recoverable WAL; no automatic failover is assumed. Define how to reconcile accepted bids and
outbox events before resuming. Consider safe retry and duplicate email behavior after restore.
The user has deferred the acceptable downtime and bid-data-loss decisions; they remain a gate
before real auctions, not an implicit acceptance of the planning candidates.

Monitor externally reachable application health, PostgreSQL, close/email worker execution,
finalizing lots, email backlog, disk, memory, CPU credits, backups, WAL age and certificate expiry.
Alerts must reach a named operator, and alert delivery must be tested. Define patching, image
pinning, application release, database migration, rollback/forward-fix, access review and tested
recovery runbooks. Use least privilege and avoid logging secrets, tokens, proof contents or
private document URLs. Assess security of the host, containers and supported administrative path.

### Cost and capacity

The user's infrastructure budget target is $50 per client per month, excluding the user's time; the target currency remains to be confirmed.
The prior $50-$100 USD per client per month was a rough low-usage planning range, not a quote or
guarantee. Re-estimate against the $50 target from a concrete topology in the intended region: EC2,
CPU credits, public IPv4, EBS, backup/WAL storage and requests, S3 proof storage and requests,
Cognito, SES, DNS, monitoring, egress, deployment and restore resources, and shared-service
allocation. Separately estimate total operating cost, including operator time and the cost of running multiple clients. Set a named owner, budget and alerts. Evaluate ARM `t4g.medium` (2 vCPU, 4 GiB) as a starting candidate, checking image
compatibility, CPU credits and cost. Select instance size only after representative concurrent
bidding, SSE delivery, closing and backup load tests; do not advertise a capacity or recovery target before measurement.
The user expects very low initial client and bidder numbers and expects to increase instance size
as needed. No specific concurrency or capacity commitment has been established.

### Migration and release gates

Keep PostgreSQL version and extensions compatible with the contemplated RDS target. Rehearse a
PostgreSQL migration including data, roles, policies, functions and grants; plan write suspension,
reconciliation, verification and rollback at cutover. API/worker migration to Lambda is optional
and independent of moving the database to RDS. Do not treat either as an automatic container move.

Before any client or real data: approve architecture and account/region, isolation, domains,
credentials, recovery targets and support ownership; review infrastructure, auth, role and worker
changes; complete tenant-sensitive and auction-critical tests; demonstrate clean installation,
backup/restore and upgrade; verify staff and bidder journeys and SES delivery; load-test the chosen
size; and complete the existing database migration review and production sign-off gates. All AWS
commands remain user-operated unless explicitly authorized in the current session under AGENTS.md.

### Decisions still needed

1. Production account and region, client isolation and resource ownership.
2. Customer/domain onboarding, identity-pool layout, sender identity, document and backup isolation,
   provider access, data export, retention and offboarding. Export and retention are deferred.
3. Acceptable data loss and recovery time, support availability, incident procedures, backup
   retention and who pays for recovery and restores.
4. Peak load assumptions, feasibility of the $50 per-client infrastructure target, monitoring/alert
   recipients and sizing.
5. Exact network, TLS, trusted host/CORS/callback design, instance credential delivery, worker
   adapters, deployment/update mechanism and SSE failure behavior.
6. Staged infrastructure/security review and a bounded implementation plan before implementation.

Runtime dependencies must be inventoried before deployment: removing Lambda does not remove Cognito/JWKS, S3, Secrets Manager, SES, EventBridge, DynamoDB or API Gateway dependencies automatically. Preserve the complete migration chain, checksums, role/setup scripts and tests. Migration 055 can enqueue broadcast rows even when the EventBridge wakeup is disabled; review queue retention before replacing legacy delivery.

### Implementation planning

The [roadmap](../roadmap/roadmap.md) is the single ordered plan for current work, dependencies,
verification and release gates. This architecture does not authorize implementation or deployment.
Use synthetic data until the applicable release gates are met.

## Architecture: SSE live-update design for review

The user selected SSE and removed periodic polling as a fallback. Existing polling and WebSocket
code is legacy and has not yet been replaced. Use synthetic data; do not deploy or use real client data
without the required authorization.

### Reviewable implementation proposal

### Agreed checkpoint direction

The user agreed to ordered delivery checkpoints as the direction for freshness evidence. This is a
design contract for technical review, not an approved implementation or release acceptance:

- Record each relevant change and its notification atomically in the business transaction. Deliver
  committed changes in an order supporting checkpoints that cover every relevant earlier commit.
  Allocation order is insufficient because transactions can commit out of order. A PostgreSQL
  commit-ordered change stream is one candidate, subject to review of permissions, operations,
  recovery, retention and alternatives.
- Send checkpoints through the same ordered dispatch, fan-out and browser stream as the hints they
  cover. Define the cursor, subscription handoff, audience filtering, checkpoint generation and
  proof, including idle periods, duplicates, gaps and restarts. A full or failed queue must invalidate
  the stream or force resync, never silently drop hints while continuing to certify delivery. A
  separate heartbeat cannot establish delivery health.
- Establish the stream before the initial authoritative snapshot and reconcile hints received
  during and after the read. Show “Live” only when an unexpired checkpoint is reconciled with the
  snapshot and all earlier hints have been handled. Coalesce refreshes safely; if a hint arrives
  during a read, refresh again as needed. Define how stale snapshot responses are discarded.
- Set and verify an end-to-end freshness bound, accounting for commit-to-dispatch lag, buffering,
  checkpoint age, browser delivery and snapshot completion. An old buffered checkpoint must not
  renew confidence. A two-second checkpoint interval and eight-second expiry are starting points
  for evaluation, not approved targets or measured guarantees. “Live” means caught up through a
  recent checkpoint within the agreed bound, not instantaneous knowledge of later bids.
- On expired evidence, detected gaps, failed refresh or unhealthy delivery, show potentially stale
  information, offer retry and disable bidding until freshness is restored. Reconnect, tab resume
  and delivery restarts require a fresh snapshot and renewed evidence. Alert operators when
  delivery is unhealthy. Server-side bid and deadline validation remains authoritative.

Review and test the complete protocol before implementation, including a maximum time to detect
failure and a safe response if any bound cannot be maintained.

- Add authorized SSE streams to the local Node API for the actual bidder and staff journeys. Use
  one multiplexed stream per view where practical. Resolve tenant and audience on the server; public
  hints contain no private bidder, proof or payment information. Review session expiration,
  revocation, origin, credentials and connection limits. Native EventSource cannot send arbitrary
  authorization headers; select a reviewed credential mechanism or fetch streaming.
- Preserve the bid and close transactions and the existing transactional broadcast enqueue. Review
  a narrow local dispatcher that consumes committed outbox records, fans hints out to authorized
  streams and handles retries, shutdown, worker failures, bounded queues and outbox cleanup. Do not
  assume the current AWS worker or its delivery status provides browser replay or end-to-end proof.
  Resolve how a process restart or lost event makes every affected client stale or forces resync.
- Use hints to trigger coalesced authorized HTTP snapshots. Establish the stream before fetching its
  initial snapshot, queue hints while fetching, and refresh again if a hint arrives during the read;
  prove this ordering and reconnect recovery in tests. Reconnect after failures with backoff and
  obtain a fresh snapshot. Show stale state when a stream, dispatcher or snapshot is unhealthy;
  heartbeat alone does not prove event delivery. Define how end-to-end delivery health is detected
  even when a socket remains open, without periodic client polling.
- Preserve effective-close behavior and server-side bid validation. Do not treat SSE payloads,
  browser state or dispatcher memory as authoritative. Handle finalizing, soft close, duplicate and
  delayed hints, failed reads, suspended tabs and authorization expiry. Document what users can do
  while the stream is unavailable; no periodic polling fallback.
- Configure the reviewed proxy for streaming, no buffering, timeouts and heartbeats. Test connection
  limits, slow clients, reconnect storms, cross-tenant and private-data isolation, committed bid and
  close delivery, rollback, snapshot races, dispatcher and API restart, and stale-state behavior.
  Verify actual authenticated browser wiring, not only helper tests. Load-test representative traffic.
- Remove legacy polling and WebSocket paths only as the corresponding working SSE paths are verified;
  account for all remaining consumers, tests, configuration, dependencies and outbox retention.
  Record migration and rollback behavior. Do not silently disable event production or leave an
  unbounded queue.

Review is required before changing API route exposure, authentication/authorization, worker grants,
outbox behavior, database functions or infrastructure under the hard stops in `AGENTS.md`. This
task is a proposed design for that review, not evidence that SSE is implemented or production-ready.


## AuctionPro Database Schema and RLS Design

**Status:** Proposed detailed schema and isolation design; reconciliation and review remain open.  
**Original document:** Database Schema and RLS Design  
**Rewritten date:** July 1, 2026  
**Primary audience:** Engineering, database, QA, security, and implementation partners  
**Related deployment direction:** [single-instance deployment](#architecture-single-instance-client-deployment-direction)

**Navigate:** [schema decisions](#3-canonical-schema-decisions) · [tables](#7-platform-and-identity-tables) ·
[RLS](#17-rls-design) · [transaction boundaries](#18-bid-transaction-function-boundary) ·
[tests](#22-automated-test-requirements)

---

### 1. Executive Decision

Each single-tenant AuctionPro installation has its own PostgreSQL database and provisions one
tenant. The existing schema retains tenant-aware keys, RLS and worker controls; the separate-client
deployment does not authorize removing them.

Tenant isolation will be enforced with:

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

AuctionPro database must support correctness, auditability, tenant isolation, and deterministic bid behavior before convenience or advanced feature breadth.

This document intentionally resolves schema-level ambiguity from the broader spec set. The canonical product choices are:

```text
Two Cognito User Pools, represented through auth_identities.
No separate staff_roles table in product.
No separate winning_lot_counts table in product.
No separate support_access_logs table in product.
Support access is controlled by support grants and audited in audit_events.
Winning-lot counts are stored on auction_registrations.
Bid idempotency boundary is tenant + auction + lot + auction_registration + idempotency key.
The bids table stores accepted bids only.
Rejected/duplicate/system-error attempts live in bid_attempts.
Advanced reserve workflows are deferred.
Background workers operate through approved functions, not broad direct table access.
```

---

### 2. Design Principles

#### 2.1 PostgreSQL owns critical auction truth

The application may cache, project, export, or broadcast auction state. Those are read models or delivery mechanisms. The source of truth remains PostgreSQL.

The bid engine and lot close engine must be recoverable from stored records, not from worker or API process memory, browser state, CloudWatch logs, SQS messages, Redis, or SSE events.

#### 2.2 Tenant isolation is part of the product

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
clean expired idempotency keys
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

Rejected attempts, duplicate submissions, and unexpected system errors live in `bid_attempts` where retained for audit/support/debugging.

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

`not_registered` is a derived state, not a stored `auction_registrations.registration_status`, because no registration row exists yet.

---

### 7. Platform and Identity Tables

Platform and identity tables are not ordinary tenant-owned business tables. Access to them should be tightly controlled through application authorization and helper functions.

#### 7.1 `tenants`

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

Temporary dedupe records for bid requests.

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

Cleanup guidance:

```text
Delete expired idempotency rows after 7-30 days.
Do not delete bids.
Do not delete audit_events.
Do not use idempotency records as bid history.
```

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

#### 17.2 Tenant isolation policy pattern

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
close_due_lots(p_limit, p_request_id)
claim_email_outbox_batch(p_limit, p_request_id)
cleanup_expired_bid_idempotency_keys(p_limit, p_request_id)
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
expired idempotency cleanup does not delete bids or audit events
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


## AuctionPro Native Auction Engine Rules

### Timed Online Auction Rules for the product

**Product Name:** AuctionPro  
**Document Type:** Product and domain rules  
**Status:** Intended product-rule authority; detailed review and reconciliation remain open.  
**Audience:** Product, engineering, QA, design, support, and operations  
**product Auction Type:** Timed online auctions
**Last Updated:** July 1, 2026

**Navigate:** [feature boundaries](#4-product-feature-boundaries) · [lifecycles](#6-status-lifecycles) ·
[eligibility](#9-bidder-eligibility-rules) · [bidding](#15-bid-placement-rules) ·
[closing](#18-lot-closing-rules) · [tests](#26-required-test-scenarios)

---

### 1. Purpose

This document defines the domain rules for AuctionPro's native timed-auction engine.

The auction engine is the most important correctness boundary in AuctionPro. It decides:

- when an auction can accept bids;
- when a lot can accept bids;
- whether a bidder is eligible to bid;
- whether a bid amount is valid;
- who is currently leading a lot;
- when a bidder is outbid;
- how winning-lot counts are calculated;
- how bidder-specific winning-lot limits are enforced;
- when soft-close extensions apply;
- when lots close;
- when lots are sold, passed, withdrawn, or archived;
- which actions must be audited;
- which failures must be visible to staff;
- and which test scenarios must pass before pilot use.

This section defines the product and domain behavior that the architecture, schema, APIs, database functions, staff dashboard, and bidder UI must support.

The applicable authority boundaries are:

1. The single-instance deployment section of this document for the current client deployment direction.
2. Database Schema and RLS Design for schema and tenant isolation.
3. `place_bid(...)` Transaction Specification for bid-placement implementation details.
4. Lot Closing Transaction Specification for close-worker and final-outcome details.
5. The native auction engine rules section for product/domain behavior.
6. `docs/AuctionPro_Product_Vision.md` for broader user-facing direction.

These sections should describe one coherent engine.

---

### 2. Canonical product Engine Position

AuctionPro supports native timed online auctions.

A timed online auction is an auction where:

- an auction has configured bidding open and close times;
- lots are published online;
- eligible bidders place bids through AuctionPro;
- each lot has a current bid and current leading bidder when accepted bids exist;
- each lot has a scheduled close time;
- soft-close rules may extend a lot's effective close time;
- the system determines final outcomes;
- staff monitor auction activity from a dashboard;
- and all important engine decisions are auditable.

AuctionPro is not a live webcast auction platform, a floor-bidding clerk system, a public marketplace, a payment processor, or a shipping system. It supports proxy/automatic bidding through bidder-set maximums and automatic counter-raises.

AuctionPro must prove one thing first:

> AuctionPro can safely run a real timed online auction with bidder registration, deposit review, winning-lot limits, clear bid decisions, reliable lot closing, and staff visibility.

---

### 3. Non-Negotiable Engine Principles

#### 3.1 Correctness before convenience

AuctionPro must not knowingly show or persist the wrong:

- current bid;
- current leading bidder;
- bidder eligibility state;
- winning-lot count;
- final winning bidder;
- final sale amount;
- lot outcome;
- or audit history.

When the system cannot safely accept a bid, it must reject the bid clearly rather than guess.

#### 3.2 Deterministic behavior

The same starting state and same attempted command must produce the same result.

Bid acceptance, bid rejection, bidder limit enforcement, lot closing, winner calculation, and final outcomes must be rule-based and testable.

#### 3.3 PostgreSQL is the durable source of truth

PostgreSQL owns durable auction-engine state, including:

- auctions;
- lots;
- accepted bids;
- retained bid attempts;
- current lot state;
- final lot outcomes;
- bidder registrations;
- deposit and proof-review state;
- winning-lot count fields;
- audit events;
- email outbox rows;
- exports and reporting records where applicable.

The target design uses SSE refresh hints and authoritative HTTP snapshots for live updates; this design remains subject to review and verification. Durable auction state must be recoverable from PostgreSQL.

#### 3.4 Tenant isolation is mandatory

Every tenant-owned engine decision is scoped by `tenant_id`.

The engine must never allow one tenant's staff, bidders, lots, bids, registrations, documents, audit events, or reports to leak into another tenant's context.

Application code must not trust user-supplied tenant identifiers. Tenant context is resolved from the host/subdomain and authorized through Postgres membership or registration records.

#### 3.5 Clear rejection reasons

Every rejected bid must have a stable reason code.

The bidder UI may translate the code into friendly wording, but the code itself must be retained for staff visibility, support investigation, analytics, and tests.

#### 3.6 Staff visibility

Staff must be able to understand auction state without database access.

The staff dashboard should show:

- who is approved;
- who is awaiting review;
- who is blocked;
- who has reached their limit;
- who is leading each lot;
- which lots are open, finalizing, sold, passed, withdrawn, or archived;
- which bids were accepted;
- which rejected bid attempts are worth surfacing;
- which lots are stuck or require review;
- and which system jobs or notifications failed.

#### 3.7 Auditability

Important actions must be traceable.

AuctionPro must preserve a durable history of:

- accepted bids;
- retained rejected attempts;
- bidder approval decisions;
- proof/deposit review decisions;
- manual blocks and unblocks;
- limit changes;
- lot withdrawals;
- lot close outcomes;
- soft-close extensions;
- system-worker actions;
- support/operator access;
- and system failures that affect auction operations.

#### 3.8 No silent failure

If bid placement, lot closing, proof upload, email delivery, SSE delivery, or dashboard state fails in a way that affects auction operations, the failure must be visible to staff or operators.

A notification failure must not change auction outcome. A dashboard failure must not change bid acceptance. A close-worker failure must not make late bids valid.

---

### 4. product Feature Boundaries

#### 4.1 In scope for the native engine

AuctionPro engine includes:

- timed online auctions;
- auction statuses;
- lot statuses;
- bidder account status checks;
- auction registration checks;
- terms acceptance checks;
- proof-of-payment review state;
- deposit verification state;
- manual bidder blocking;
- bidder-specific maximum winning-lot limits;
- proxy bidding with bidder-set maximums and automatic counter-raises;
- accepted bid history;
- retained rejected bid attempts where useful;
- idempotent bid submission;
- current leading bidder tracking;
- current bid tracking;
- next required bid calculation;
- soft-close behavior;
- derived `finalizing` display state;
- automatic sold/passed lot outcomes;
- staff lot withdrawal;
- staff limit changes;
- staff manual block/unblock;
- audit events;
- email outbox rows;
- operational failure visibility;
- and required engine tests.

#### 4.2 Out of scope for product

AuctionPro engine does not support:

- live webcast auctions;
- floor bids;
- hybrid floor/online bidding;
- auctioneer clerking console;
- sealed bids;
- buy-now;
- make-offer;
- automatic payment capture;
- automatic deposit verification;
- automatic bidder identity verification;
- advanced reserve-price workflows;
- reserve-price intelligence;
- complex bundled lots;
- multi-ring auctions;
- multi-currency bidding inside one auction;
- advanced increment tables unless separately approved;
- public cross-tenant marketplace discovery;
- live audio/video;
- automatic fraud enforcement;
- customer-facing AI assistance.

These features may be considered after the timed-auction product is proven.

---

### 5. Core Entities

#### 5.1 Tenant

A tenant represents one auctioneer or auction business using AuctionPro.
Each client installation is intended to provision one tenant; the existing tenant-scoped model
and its isolation tests remain in force.

Rules:

- every auction belongs to one tenant;
- every lot belongs to one auction under one tenant;
- every auction registration belongs to one tenant and one auction;
- every proof upload, bid, bid attempt, email outbox row, and audit event must be tenant-scoped where it relates to tenant data;
- staff from one tenant must not access another tenant's tenant-owned data;
- platform support/operator access must be explicit, controlled, and audited.

#### 5.2 User and identity

AuctionPro distinguishes platform identity from auction participation.

A user may authenticate through Cognito, but Cognito does not prove that the user may act inside a tenant or bid in an auction.

The engine must rely on Postgres records for:

- staff membership;
- staff role;
- bidder profile;
- auction registration;
- bidder readiness;
- deposit/proof approval;
- support access authorization;
- and platform-admin permissions.

#### 5.3 Auction

An auction represents one sale event for one tenant.

Core auction concepts:

- tenant;
- title;
- description;
- timezone;
- currency;
- preview start time;
- bidding open time;
- bidding close time;
- status;
- soft-close settings;
- deposit requirement;
- proof-of-payment requirement;
- terms and conditions;
- payment instructions;
- pickup/shipping notes;
- audit history.

Rules:

- an auction must belong to exactly one tenant;
- an auction must have a timezone before publication;
- an auction must have bidding open and close settings before publication;
- an auction must have at least one published lot before it can meaningfully run;
- an auction may accept otherwise eligible bids while its stored status is `open` or `closing`;
- an auction in `closed` or `archived` status cannot accept new bids;
- auction status transitions must be audited.

#### 5.4 Lot

A lot represents one item, group of items, or sale unit in an auction.

Core lot concepts:

- tenant;
- auction;
- lot number;
- title;
- description;
- images;
- category;
- opening bid;
- minimum bid increment;
- current bid amount;
- current leading registration;
- current leading bidder profile/user as needed for reads;
- bid count;
- scheduled close time;
- effective close time;
- soft-close extension count;
- stored status;
- derived display status;
- final winning registration;
- final winning bidder;
- final sale amount;
- audit history.

Rules:

- a lot must belong to exactly one auction under one tenant;
- a lot must have a title;
- a lot must have an opening bid;
- a lot must have a minimum bid increment;
- a lot must have a scheduled close time;
- only `open` lots can accept bids;
- `sold`, `passed`, `withdrawn`, and `archived` lots cannot accept bids;
- a stored `open` lot whose effective close time has passed must be displayed as `finalizing`, not as truly open.

#### 5.5 Bidder account

A bidder account represents a person or organization using AuctionPro to participate in auctions.

A bidder account alone does not grant permission to bid.

Bidder account statuses:

- `active`
- `suspended`
- `closed`

Rules:

- suspended bidders cannot bid;
- closed accounts cannot bid;
- bidders must register for each auction before bidding;
- bidder identity and contact information must be retained according to the platform's data-retention policy.

#### 5.6 Auction registration

An auction registration represents one bidder's permission state for one auction.

This is the primary participation boundary for bidding.

Core registration concepts:

- tenant;
- auction;
- bidder profile;
- user;
- registration status;
- accepted terms timestamp;
- proof status;
- deposit status;
- verified deposit amount;
- verified deposit currency;
- maximum winning-lot limit;
- current-leading lot count;
- sold-lot count;
- total winning-lot count;
- readiness status;
- blockers;
- manual block state;
- staff notes;
- reviewed by;
- reviewed at;
- audit history.

Rules:

- a bidder must have an eligible registration for the auction before placing bids;
- winning-lot count fields are stored on `auction_registrations` for the product;
- there is no separate product `winning_lot_counts` table;
- readiness is recalculated when registration, deposit, proof, manual block, limit, bid, lot close, pass, or withdrawal state changes.

#### 5.7 Accepted bid

An accepted bid is a durable record of a bid that changed or confirmed lot bidding history.

In the product, the `bids` table stores accepted bids only.

Rules:

- an accepted bid belongs to one tenant, one auction, one lot, and one auction registration;
- accepted bids are immutable for normal operations;
- accepted bids are never deleted as part of idempotency cleanup;
- accepted bids are the bid history for reports, staff review, and winner reconstruction;
- rejected, duplicate, and system-error attempts belong in `bid_attempts` when retained.

#### 5.8 Bid attempt

A bid attempt represents a bidder's attempt to place a bid, including attempts that are rejected, duplicate, malformed after authentication, or failed because of a system error.

Rules:

- not every unauthenticated or malformed HTTP request must become a bid attempt;
- rejected attempts should be retained when useful for support, audit, abuse detection, or auction-day debugging;
- retained attempts must include the reason code;
- retained attempts must be tenant-scoped when a tenant is known;
- retained attempts must not be confused with accepted bid history.

#### 5.9 Bid idempotency record

A bid idempotency record is a short-retention deduplication/result-replay record.

Canonical bid idempotency boundary:

```text
tenant_id + auction_id + lot_id + auction_registration_id + idempotency_key
```

Rules:

- every bid request must include an idempotency key;
- the same idempotency key for the same boundary must not create more than one accepted bid;
- the same key reused with a materially different request must be rejected;
- idempotency records are not the audit trail;
- expired idempotency records may be cleaned up after the configured retention period;
- accepted bids, retained bid attempts, and audit events must not be deleted during idempotency cleanup.

---

### 6. Status Lifecycles

#### 6.1 Stored auction statuses

Stored auction statuses are:

```text
draft
published
open
closing
closed
archived
```

##### Draft

Rules:

- internal to staff;
- not visible publicly;
- cannot accept bids;
- staff may edit auction settings and lots.

##### Published

Rules:

- public catalogue may be visible;
- bidder registration may be allowed;
- lots may be visible if published;
- bidding is not active until the auction status becomes `open`.

##### Open

Rules:

- auction can accept bids on open lots;
- bidder registration may continue if the auctioneer allows it;
- staff can monitor activity;
- lot close times and soft-close rules are active.

##### Closing

Rules:

- transition to `closing` when the first lot closes, if other lots remain unfinished;
- no new lots should open;
- some lots may still be open because of staggered close times or soft-close extensions;
- open lots can still accept bids until their own effective close times;
- closed/final lots cannot accept bids;
- auction remains `closing` until all active lots have final outcomes or are withdrawn.

##### Closed

Rules:

- auction cannot accept bids;
- all active lots must have final outcomes or be withdrawn; a lot awaiting staff review is not final;
- bidders may view results where allowed;
- staff may export reports;
- post-auction workflows may begin.

##### Archived

Rules:

- historical/read-only for normal staff;
- no bids accepted;
- no normal lot edits;
- audit history and reports remain available.

#### 6.2 Stored lot statuses

Stored lot statuses are:

```text
draft
published
open
sold
passed
withdrawn
archived
```

`finalizing` is not a stored lot status.

##### Draft lot

Rules:

- internal to staff;
- not visible publicly;
- cannot accept bids;
- staff may edit freely.

##### Published lot

Rules:

- visible in the catalogue where the auction is visible;
- cannot accept bids until the lot is opened and the auction is in a bid-accepting state;
- edits after publication should be audited.

##### Open lot

Rules:

- can accept bids only while the auction status allows bidding and server time is before the lot's effective close time;
- soft-close rules may extend its effective close time;
- bid placement must lock and validate current lot state before accepting a bid.

##### Sold lot

Rules:

- closed with a winning bidder;
- cannot accept new bids;
- final winner is recorded;
- final sale amount is recorded;
- sold lot remains counted toward the winner's winning-lot count;
- outcome is audited.

##### Passed lot

Rules:

- closed without a sale;
- cannot accept new bids;
- no final winner is recorded;
- no final sale amount is recorded;
- does not count toward any bidder's winning-lot count;
- outcome is audited.

product default:

- lot with at least one accepted bid sells;
- lot with no accepted bids passes;
- hidden reserve enforcement is not part of product.

##### Withdrawn lot

Rules:

- removed from bidding by staff;
- cannot accept bids;
- does not count toward bidder limits;
- staff reason is required;
- affected winning-lot counts must be recalculated;
- withdrawal is audited.

##### Archived lot

Rules:

- historical/read-only for normal staff;
- no bidding;
- no normal edits;
- available for reports and audit history.

#### 6.3 Derived lot display statuses

The read API may derive display-only statuses from stored state and time:

```text
upcoming
open
closing
finalizing
sold
passed
withdrawn
archived
```

`finalizing` is derived when:

```text
lots.status = 'open'
and server_now >= lots.effective_close_at
```

During `finalizing`:

- bid button is disabled;
- read API returns `canAcceptBids = false`;
- countdown shows closed/finalizing;
- staff dashboard shows finalizing/closing;
- SSE updates and snapshot recovery continue until the lot becomes `sold`, `passed`, or `withdrawn`; show stale state if recovery fails;
- bid API rejects new bids as `LOT_CLOSED`.

The stored lot remains `open` only until the close worker persists the final outcome. The UI must not present that state as bid-accepting.

---

### 7. Auction Open Rules

An auction can accept bids only when:

- tenant is active;
- auction belongs to the resolved tenant;
- auction status is `open` or `closing`;
- server time is at or after the auction's bidding open time;
- server time is before the relevant lot's effective close time;
- the lot is open;
- and the bidder/registration/bid amount validations pass.

If the auction status is neither `open` nor `closing`, the bid must be rejected as:

```text
AUCTION_NOT_OPEN
```

For the product, the stored auction status is authoritative. Time alone should not silently cause an auction to accept bids if staff has not opened it or the system has not transitioned it as expected.

---

### 8. Lot Open Rules

A lot can accept bids only when:

- tenant is active;
- auction is open;
- lot belongs to the auction and tenant;
- stored lot status is `open`;
- server time is before `effective_close_at`;
- lot is not sold, passed, withdrawn, or archived;
- and bid validation passes.

If the stored lot status is not `open`, the bid must be rejected using the most specific applicable reason:

- `LOT_NOT_OPEN`
- `LOT_CLOSED`
- `LOT_WITHDRAWN`

If server time is at or after `effective_close_at`, the bid must be rejected as:

```text
LOT_CLOSED
```

Server time is authoritative.

---

### 9. Bidder Eligibility Rules

Before accepting a bid, the engine must verify bidder eligibility.

A bidder is eligible to bid only if all required conditions are true:

- user is authenticated;
- bidder account exists;
- bidder account status is `active`;
- bidder has a bidder profile where required;
- bidder has an auction registration for the auction;
- bidder accepted auction terms;
- registration status is `approved`;
- required proof of payment is verified, if proof is required;
- required deposit is verified, if deposit is required;
- bidder is not manually blocked;
- bidder has a valid maximum winning-lot limit or explicitly unlimited limit;
- resulting winning-lot count does not exceed the approved limit;
- auction is open;
- lot is open;
- bid amount is valid;
- and the bid transaction begins before the lot's effective close time.

Readiness is a product-facing summary of these underlying checks. The engine must validate the underlying fields, not merely trust a stale readiness label.

---

### 10. Standard Bid Rejection Reasons

The engine must use stable reason codes.

| Condition | Code | Bidder-facing meaning |
|---|---|---|
| User is not authenticated | `BIDDER_NOT_LOGGED_IN` | Please log in before bidding. |
| Account suspended or closed | `BIDDER_ACCOUNT_NOT_ACTIVE` | Your account is not currently eligible to bid. |
| No auction registration | `BIDDER_NOT_REGISTERED` | You must register for this auction before bidding. |
| Terms not accepted | `TERMS_NOT_ACCEPTED` | Please accept the auction terms before bidding. |
| Registration pending/review | `REGISTRATION_PENDING` | Your registration is still awaiting approval. |
| Registration rejected | `REGISTRATION_REJECTED` | Your registration was not approved for this auction. |
| Manual block | `BIDDER_BLOCKED` | Your bidding access is currently blocked. Please contact the auction team. |
| Deposit required | `DEPOSIT_REQUIRED` | A deposit is required before you can bid. |
| Deposit not verified | `DEPOSIT_NOT_VERIFIED` | Your deposit has not been verified yet. |
| Proof pending review | `PROOF_PENDING_REVIEW` | Your proof of payment is still under review. |
| Proof rejected | `PROOF_REJECTED` | Your proof of payment was not approved. |
| Limit is zero or missing | `LIMIT_ZERO` | Your bidding limit has not been approved yet. |
| Resulting count exceeds limit | `LIMIT_REACHED` | You have reached your approved winning-lot limit for this auction. |
| Auction is not open | `AUCTION_NOT_OPEN` | This auction is not open for bidding. |
| Lot is not open | `LOT_NOT_OPEN` | This lot is not open for bidding. |
| Lot effective close time has passed | `LOT_CLOSED` | This lot has closed. |
| Lot withdrawn | `LOT_WITHDRAWN` | This lot has been withdrawn. |
| Amount below next required bid | `BID_TOO_LOW` | Your bid must be at least the next required bid. |
| Duplicate request | `DUPLICATE_BID_REQUEST` | This bid request was already processed. |
| Idempotency key reused differently | `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` | This bid request key was already used for a different bid. Please refresh and try again. |
| Unexpected failure | `SYSTEM_ERROR` | We could not safely place your bid. Please refresh and try again. |

The UI may improve the wording, but it must preserve the reason code for staff/support visibility.

---

### 11. Bid Amount Rules

A bid amount is valid only when:

- amount is present;
- amount is numeric;
- amount is positive;
- amount uses the auction currency;
- amount has valid currency precision;
- amount is not below the opening bid when no accepted bid exists;
- amount is not below the next required bid when a current bid exists;
- and no newer accepted bid has made the attempted amount too low by the time the transaction locks and validates current lot state.

For the product, AuctionPro uses a fixed minimum increment per lot.

If no accepted bid exists:

```text
next_required_bid = opening_bid
```

If an accepted bid exists:

```text
next_required_bid = current_bid_amount + minimum_bid_increment
```

Example:

```text
opening bid: $100
minimum increment: $10
no accepted bid exists
next required bid: $100
```

After a $100 bid is accepted:

```text
current bid: $100
minimum increment: $10
next required bid: $110
```

A bid below the next required bid must be rejected as:

```text
BID_TOO_LOW
```

---

### 12. Current Leading Bidder Rules

#### 12.1 First accepted bid

When the first valid bid is accepted on a lot:

- the bid is inserted into accepted bid history;
- lot current bid becomes the bid amount;
- bidder's auction registration becomes the current leading registration;
- bid count increases;
- bidder gains one current-leading counted lot;
- winning-lot counts are recalculated;
- readiness is recalculated;
- audit events are written;
- applicable email outbox rows may be inserted.

#### 12.2 Higher accepted bid from another bidder

When another bidder places a valid higher bid:

- the new bid is inserted into accepted bid history;
- lot current bid becomes the new amount;
- current leading registration changes to the new bidder's registration;
- previous leading registration loses that current-leading lot;
- new leading registration gains that current-leading lot;
- affected winning-lot counts are recalculated;
- affected readiness values are recalculated;
- previous leader may receive an outbid notification through the outbox;
- audit events are written.

#### 12.3 Same-bidder self-raise

When the current leading bidder places a valid higher bid on the same lot:

- the new bid is inserted into accepted bid history;
- lot current bid increases;
- current leading registration remains the same;
- bid count increases;
- the bidder's winning-lot count does not increase;
- readiness is recalculated if needed;
- audit events are written.

Important rule:

> A bidder must never gain duplicate winning-lot count for the same lot.

#### 12.4 Bid history visibility

Accepted bid history must be preserved.

Bidder-facing history may hide sensitive bidder identity details.

Staff-facing history may show fuller bidder identity details according to tenant role permissions.

---

### 13. Winning-Lot Count Rules

Winning-lot count is central to AuctionPro's deposit-backed bidding control.

#### 13.1 Count storage

For the product, winning-lot count fields are stored on `auction_registrations`:

- `current_leading_lot_count`
- `sold_lot_count`
- `total_winning_lot_count`

There is no separate `winning_lot_counts` table in the product.

#### 13.2 Counted winning lot

A counted winning lot is either:

1. an open lot where the bidder's auction registration is currently leading; or
2. a closed lot that was sold to that bidder's auction registration.

#### 13.3 Current-leading lots

Current-leading open lots count toward the bidder's winning-lot limit.

Example:

```text
Bidder leads Lot 3 and Lot 8.
Neither lot has closed.
current_leading_lot_count = 2
sold_lot_count = 0
total_winning_lot_count = 2
```

#### 13.4 Sold lots

Sold lots remain counted toward the winning bidder's limit for the rest of the auction.

Example:

```text
Bidder wins Lot 3.
Lot 3 closes as sold.
Bidder later leads Lot 8.
current_leading_lot_count = 1
sold_lot_count = 1
total_winning_lot_count = 2
```

#### 13.5 Passed lots

Passed lots do not count.

If a bidder was leading a lot and the lot is passed through a staff action or future approved rule, that bidder's count must be recalculated.

For automatic product close behavior, a lot with an accepted bid should sell rather than pass.

#### 13.6 Withdrawn lots

Withdrawn lots do not count.

If staff withdraws a lot after accepted bids exist:

- the lot stops accepting bids;
- any current-leading count for that lot is removed;
- affected readiness is recalculated;
- the withdrawal reason is audited.

#### 13.7 Outbid bidder

When a bidder is outbid on an open lot:

- they lose that current-leading counted lot;
- their `current_leading_lot_count` decreases;
- their `total_winning_lot_count` decreases unless offset by other counted lots;
- their readiness is recalculated.

#### 13.8 New leading bidder

When a bidder becomes the new leading bidder on an open lot:

- they gain that current-leading counted lot;
- their `current_leading_lot_count` increases unless they were already leading that same lot;
- their `total_winning_lot_count` is recalculated;
- their readiness is recalculated.

#### 13.9 Count correctness requirement

Winning-lot counts must remain correct under concurrent bidding.

Bid placement must serialize relevant registration-level limit checks so that a bidder cannot place simultaneous bids on different lots and exceed their approved maximum winning-lot limit.

---

### 14. Maximum Winning-Lot Limit Rules

Each auction registration may have a maximum winning-lot limit.

This limit means the number of counted lots the bidder may lead or win in that auction.

#### 14.1 Limit values

Supported product values:

1. `0` or effectively unset: bidder cannot bid.
2. Positive integer: bidder may lead/win up to that number of counted lots.
3. Explicit unlimited flag/value: count is tracked, but count-based blocking is disabled.

Unlimited must be a deliberate staff decision, not an accidental null.

#### 14.2 Zero limit

If the bidder's maximum winning-lot limit is zero or no approved limit exists:

- bidder is not eligible to bid;
- readiness should show a blocker;
- staff should see that the bidder needs a limit set.

Rejection reason:

```text
LIMIT_ZERO
```

#### 14.3 Positive limit

If the bidder has a positive limit:

- they may place a bid only if the resulting count after acceptance would not exceed the limit;
- they may become ineligible when their count reaches the limit;
- they may become eligible again if they fall below the limit and no other blocker exists.

The engine must validate the resulting count, not just the pre-bid count.

Example:

```text
Bidder limit: 2
Bidder already leads Lot 1 and Lot 7
Total winning-lot count: 2
Bidder attempts to bid on Lot 9
Result: reject LIMIT_REACHED
```

#### 14.4 Unlimited limit

If staff explicitly grants unlimited bidding:

- winning-lot counts are still tracked;
- the count does not block the bidder;
- manual block still blocks the bidder;
- the staff dashboard must make unlimited status visible.

#### 14.5 Limit reached

A bidder reaches the limit when:

```text
total_winning_lot_count >= max_winning_lot_limit
```

This applies only when the limit is a positive integer.

When a bidder reaches their limit:

- readiness becomes or includes `limit_reached`;
- bidder cannot place additional bids that would gain another counted lot;
- bidder-facing UI should explain the reason;
- staff dashboard should show the bidder at limit;
- staff may raise the limit after review.

Rejection reason:

```text
LIMIT_REACHED
```

#### 14.6 Falling below limit

A bidder may fall below their limit when:

- they are outbid on an open lot;
- a lot they led is withdrawn;
- a staff action reduces their counted lots;
- staff raises their approved limit.

If they fall below limit:

- readiness recalculates;
- bidder may become eligible if no other blocker exists;
- manual blocks must not be automatically reversed.

#### 14.7 Staff limit changes

Staff may change a bidder's limit if their role permits it.

Rules:

- limit change is audited;
- reason should be captured where appropriate;
- readiness recalculates immediately;
- lowering a limit may immediately restrict bidding;
- raising a limit may restore eligibility if no other blockers exist.

---

### 15. Bid Placement Rules

Bid placement is exposed through the API as:

```text
POST /auctions/{auctionId}/lots/{lotId}/bids
```

The API handler performs outer application concerns:

- authenticate user;
- resolve tenant from host/subdomain;
- authorize tenant context;
- validate basic request shape;
- open database transaction;
- set RLS context with `SET LOCAL`;
- call `place_bid(...)`;
- commit or rollback;
- return the result.

The database transaction performs the core engine decision.

#### 15.1 Transaction requirements

For an accepted bid, the engine must perform the core work inside one safe transaction:

1. Validate raw input.
2. Resolve tenant context.
3. Resolve bidder profile and auction registration.
4. Claim/read idempotency record.
5. Lock the lot row.
6. Lock affected registration rows.
7. Acquire required registration-level advisory lock for limit safety.
8. Load auction state.
9. Validate auction status.
10. Validate lot status and effective close time.
11. Validate bidder account status.
12. Validate registration/terms/proof/deposit/manual block state.
13. Validate resulting winning-lot count.
14. Validate bid amount against current state.
15. Insert accepted bid.
16. Update lot current bid/current leader/bid count.
17. Update affected winning-lot count fields.
18. Recalculate affected readiness.
19. Apply soft-close extension where required.
20. Insert audit events.
21. Insert email outbox rows where required.
22. Store idempotency result.
23. Return response JSON.

If any required step fails, no partial accepted bid state may remain.

#### 15.2 Race conditions

If two bidders submit bids close together:

- one transaction obtains the lot lock first;
- the first transaction validates against current state;
- the second transaction validates against the updated state after the first commits;
- the second bid may be rejected as `BID_TOO_LOW` or accepted if it still meets the new required bid;
- the system must never allow two current leading bidders for the same lot.

#### 15.3 Concurrent multi-lot bidding by the same bidder

The lot lock protects one lot. It does not by itself protect a bidder from winning too many lots through concurrent bids on different lots.

Therefore, bid placement must serialize limit checks for the same auction registration across different lots.

The transaction specification requires a transaction-scoped advisory lock or equivalent registration-level serialization for the bidding registration.

#### 15.4 Partial failure

If bid placement fails unexpectedly:

- accepted bid must not be partially inserted;
- lot current state must not be partially updated;
- count updates must not be partial;
- the transaction rolls back;
- the bidder receives a safe failure message;
- system error is logged;
- staff/operator visibility is provided when relevant.

---

### 16. Bid Idempotency Rules

Bid idempotency is mandatory.

#### 16.1 Request requirement

Each bid request must include an idempotency key.

The key may be generated by the client or issued by the server, but it must be unique for the bidder's intended bid submission.

Missing or invalid keys must be rejected before accepted bid state is created.

#### 16.2 Canonical boundary

The canonical idempotency boundary is:

```text
tenant_id + auction_id + lot_id + auction_registration_id + idempotency_key
```

Do not implement idempotency only by `user_id`, `bidder_profile_id`, or raw `idempotency_key`.

#### 16.3 Duplicate request behavior

If the same request is submitted again:

- do not create another accepted bid;
- return the original result where possible;
- otherwise return a duplicate result that preserves the original outcome semantics.

Reason/code:

```text
DUPLICATE_BID_REQUEST
```

#### 16.4 Key reused with different request

If the same idempotency key is reused within the same boundary for a materially different bid request, such as a different amount:

- reject the request;
- do not create a new accepted bid;
- preserve the conflict for support/debugging where useful.

Reason/code:

```text
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

---

### 17. Soft-Close Rules

Soft close prevents last-second bidding from unfairly ending a lot before other bidders can respond.

#### 17.1 Definition

**Agreed product rule:** Calculate the new deadline from the accepted bid decision time, not
from the existing deadline. Use the same reviewed database decision time as the deadline check.
The deadline must never move earlier; review configuration and behavior when decision time plus
the configured extension does not exceed the existing deadline before implementation.

If a valid accepted bid is placed within a configured window before the lot's effective close time, the lot's effective close time may be extended by a configured duration.

Example:

```text
lot effective close time: 2:00 PM
trigger window: 2 minutes
extension duration: 2 minutes
valid bid accepted at: 1:59 PM
new effective close time: 2:01 PM
```

#### 17.2 product configuration

For the product, soft-close settings are configured at auction level and apply to all lots in the auction.

Settings:

- enabled/disabled;
- trigger window seconds;
- extension seconds;
- optional maximum extension count.

#### 17.3 Soft-close application rules

- only accepted bids can trigger soft close;
- rejected bids do not extend close time;
- duplicate bid replays do not extend close time again;
- soft close applies only while the lot is still open;
- new effective close time must be persisted in PostgreSQL;
- new close time must be visible to bidders and staff;
- extension count must be updated;
- extension must be audited or recorded in lot activity.

#### 17.4 Maximum extensions

If a maximum extension count is configured:

- the lot must not extend beyond that count;
- staff and bidder UI should show closing behavior clearly;
- bids may still be accepted before close if they otherwise meet the rules, but no further extension occurs once the cap is reached.

If no maximum is configured, the lot may keep extending as valid bids arrive inside the trigger window.

---

### 18. Lot Closing Rules

Lots close based on their effective close time.

```text
effective_close_at = the current deadline, initially scheduled_close_at and updated by qualifying accepted bids
```

Server time is authoritative.

#### 18.1 Bid-time close rule

If the bid transaction begins at or after the lot's effective close time, the bid must be rejected as:

```text
LOT_CLOSED
```

The close worker does not decide whether late bids are valid. Bid-time correctness is enforced by `place_bid(...)`.

#### 18.2 Scheduled close worker

AuctionPro uses a scheduled server-side close worker running once per minute. This is not client polling.

The close worker is responsible for persisting final outcomes, not for permitting or rejecting late bids.

On each run, it should:

- find due open lots;
- lock a small batch safely;
- close each lot in a database transaction;
- mark sold or passed;
- write final winner and final amount if sold;
- recalculate affected winning-lot counts and readiness;
- write audit events;
- insert email outbox rows;
- update auction status where applicable;
- log results;
- expose failures to staff/operators where relevant.

#### 18.3 Derived finalizing gap

Because the close worker runs on a schedule, a lot may temporarily be stored as:

```text
status = open
server_now >= effective_close_at
```

During this gap, read APIs must return:

```json
{
  "storedStatus": "open",
  "displayStatus": "finalizing",
  "canAcceptBids": false
}
```

This prevents the UI from showing a bid-accepting state after the close time has passed.

#### 18.4 Sold outcome

A lot is sold when:

- effective close time has passed;
- stored lot status is `open`;
- at least one accepted bid exists;
- and no explicitly specified product rule prevents sale.

For the product, hidden reserve enforcement is not implemented. Therefore, the highest accepted bid wins.

When sold:

- lot status becomes `sold`;
- final winning registration is recorded;
- final winning bidder is recorded for reads/reporting as needed;
- final sale amount is recorded;
- current-leading count is converted into sold count for the winner;
- total winning-lot count remains correct;
- readiness recalculates;
- email outbox rows may be inserted;
- audit events are written.

#### 18.5 Passed outcome

A lot is passed when:

- effective close time has passed;
- stored lot status is `open`;
- no accepted bids exist.

When passed:

- lot status becomes `passed`;
- no final winner is recorded;
- no final sale amount is recorded;
- lot does not count toward any bidder's limit;
- email outbox rows may be inserted;
- audit events are written.

For automatic product close behavior, a lot with at least one accepted bid should not pass.

#### 18.6 Withdrawn outcome

Staff may withdraw a lot when allowed by role permissions.

When withdrawn:

- lot immediately stops accepting bids;
- bidder-facing page shows withdrawn status;
- withdrawn lot does not count toward bidder limits;
- affected winning-lot counts are recalculated;
- staff reason is required;
- action is audited;
- email outbox rows may be inserted where appropriate.

#### 18.7 Idempotent close behavior

Lot closing must be idempotent.

If the close worker tries to close an already final lot, it should return a skipped result rather than mutate state again.

Final statuses:

```text
sold
passed
withdrawn
archived
```

---

### 19. Reserve-Price Rules

Advanced reserve-price behavior is not part of the product.

#### 19.1 product default

AuctionPro rule is:

- no hidden reserve enforcement;
- lot sells if it closes with at least one accepted bid;
- lot passes if it closes with no accepted bids.

Do not implement hidden reserve behavior unless the product scope is formally changed.

#### 19.2 Future reserve support

If reserve support is added later, it must be specified separately.

Future reserve rules must define:

- whether reserve is visible or hidden;
- whether bidders see reserve status;
- whether staff can edit reserve after publication;
- whether staff can lower reserve during the auction;
- whether below-reserve lots pass automatically;
- how reserve decisions are audited;
- how reserve behavior appears in exports;
- and how it affects bidder expectations.

Reserve support should not be added casually because it affects trust, bidder behavior, staff workflow, and closing logic.

---

### 20. Staff Actions and Corrections

Staff actions must be controlled by role permissions, audited, and reflected in readiness/count recalculations where appropriate.

#### 20.1 Manual block

Staff may manually block a bidder registration.

Rules:

- blocked bidder cannot bid;
- reason is required or strongly recommended;
- action is audited;
- manual block is not automatically reversed by count or deposit changes.

#### 20.2 Manual unblock

Staff may manually unblock a bidder registration.

Rules:

- action is audited;
- bidder still must satisfy all other eligibility requirements;
- unblocking does not automatically approve deposit, proof, terms, or limit.

#### 20.3 Limit change

Staff may change a bidder's maximum winning-lot limit.

Rules:

- action is audited;
- reason should be captured where appropriate;
- readiness recalculates immediately;
- lowering a limit may immediately restrict bidding;
- raising a limit may restore eligibility if no other blockers exist.

#### 20.4 Withdraw lot

Staff may withdraw a lot.

Rules:

- reason is required;
- lot stops accepting bids;
- affected winning-lot counts are recalculated;
- bidder-facing status changes to withdrawn;
- action is audited.

#### 20.5 Cancel accepted bid

Accepted bid cancellation is complex and is not part of the normal product engine.

product default:

- ordinary staff cannot cancel accepted bids;
- accepted bids are immutable for normal operations;
- support for cancellation requires a separate, explicit correction workflow.

If cancellation is added for pilot operations, it must require:

- elevated permission;
- reason;
- audit event;
- recalculation of current leading bidder;
- recalculation of winning-lot counts;
- readiness recalculation;
- careful handling of soft-close and close outcomes;
- regression tests.

#### 20.6 Reopen lot

Reopening a closed lot is deferred.

If later supported, it must require:

- elevated permission;
- reason;
- preserved prior close history;
- clear bidder-facing status;
- notification strategy;
- audit events;
- count and readiness recalculation;
- tests.

---

### 21. Audit and Activity Rules

#### 21.1 Accepted bid history

Accepted bid history must include enough information to reconstruct the bidding sequence.

At minimum, accepted bid history should include:

- tenant;
- auction;
- lot;
- bidder profile or user reference;
- auction registration;
- bid amount;
- submitted/accepted timestamp;
- previous current bid;
- resulting current bid;
- previous leading registration;
- resulting leading registration;
- idempotency key reference or hash where appropriate;
- request id;
- metadata where appropriate.

#### 21.2 Rejected bid attempts

Rejected attempts should be retained when useful for:

- support investigation;
- bidder confusion;
- auction-day debugging;
- suspicious activity review;
- limit enforcement verification;
- system error diagnosis.

Retained attempts may include:

- tenant;
- auction;
- lot;
- bidder profile/user if known;
- auction registration if known;
- attempted amount;
- reason code;
- request id;
- idempotency key hash/reference;
- timestamp;
- selected request metadata.

Avoid storing unnecessary sensitive raw request data.

#### 21.3 Audit events

The engine should audit:

- bid accepted;
- retained bid rejected;
- bidder became leading bidder;
- bidder was outbid;
- winning-lot count changed;
- bidder reached limit;
- bidder fell below limit;
- lot close extended;
- lot sold;
- lot passed;
- lot withdrawn;
- manual block;
- manual unblock;
- limit changed;
- proof uploaded;
- proof rejected;
- proof resubmission requested;
- deposit verified;
- bidder approved;
- bidder rejected;
- close-worker failure;
- email outbox failure;
- support/operator access.

Audit events should include:

- tenant;
- actor type;
- actor user where applicable;
- auction where applicable;
- lot where applicable;
- bidder/registration where applicable;
- action;
- before state;
- after state;
- reason;
- request id;
- metadata;
- timestamp.

Actor types:

- `bidder`
- `staff_user`
- `system`
- `support_operator`

Support access is captured through `audit_events`; there is no separate product `support_access_logs` table unless explicitly added later.

---

### 22. Update Freshness and SSE Expectations

The selected target design uses SSE refresh hints and authoritative HTTP snapshots, without periodic
client polling or WebSockets. Implementation, review and verification remain open. PostgreSQL remains the source of truth. Reconnect and explicit recovery obtain fresh
snapshots; stale or disconnected state must be visible.

#### 22.1 Bidder-facing freshness

Bidder views should update promptly enough for timed bidding through SSE-triggered snapshots.

The UI should refresh:

- current bid;
- next required bid;
- whether the bidder is currently leading;
- bid count;
- effective close time;
- display status;
- bidder readiness/limit state;
- rejected bid messages.

#### 22.2 Staff-facing freshness

Staff views should update:

- lot state;
- bidder readiness;
- bidder counts;
- deposit/proof state;
- recent bid activity;
- finalizing lots;
- close-worker failures;
- email outbox failures;
- unusual bid rejection spikes.

#### 22.3 Stale state

If the UI cannot confirm fresh state, it must not pretend the state is current.

The UI should show stale, reconnecting, or refresh-needed states where relevant. The proposed
live-update contract above requires bidding to remain disabled while freshness is uncertain,
pending review and verification.

Server validation always wins over stale client state.

---

### 23. Bidder-Facing Message Rules

Bidder-facing messages should be clear, specific, and calm.

#### 23.1 Accepted bid examples

```text
Your bid was accepted.
```

```text
You are currently winning this lot.
```

```text
Your bid was accepted. The lot closing time has been extended.
```

#### 23.2 Outbid examples

```text
You have been outbid on this lot.
```

```text
You are no longer the leading bidder.
```

#### 23.3 Rejected bid examples

```text
Your bid must be at least $110.
```

```text
This lot has closed.
```

```text
You must register for this auction before bidding.
```

```text
Your deposit has not been verified yet.
```

```text
You have reached your approved winning-lot limit.
```

```text
Your account is not currently eligible to bid.
```

#### 23.4 Limit message examples

When a bidder reaches their limit:

```text
You have reached your approved winning-lot limit for this auction. Please contact the auction team if you need your limit reviewed.
```

When staff raises the limit and the bidder becomes eligible:

```text
Your bidding limit has been updated. You may now continue bidding if no other restrictions apply.
```

---

### 24. Staff-Facing Engine State

Staff should have clear operational visibility.

#### 24.1 Lot-level state

For each lot, staff should see:

- lot number;
- title;
- stored status;
- derived display status;
- current bid;
- next required bid;
- current leading bidder/registration;
- bid count;
- scheduled close time;
- effective close time;
- soft-close extension count;
- final winner;
- final sale amount;
- outcome;
- warnings;
- recent activity.

#### 24.2 Bidder-registration state

For each bidder registration, staff should see:

- bidder name;
- email;
- registration status;
- proof status;
- deposit status;
- verified deposit amount;
- verified deposit currency;
- maximum winning-lot limit;
- current-leading lot count;
- sold-lot count;
- total winning-lot count;
- readiness status;
- blockers;
- manual block state;
- recent bid activity;
- staff notes where permitted.

#### 24.3 Auction-level state

For each auction, staff should see:

- auction status;
- total lots;
- published lots;
- open lots;
- finalizing lots;
- sold lots;
- passed lots;
- withdrawn lots;
- registered bidders;
- approved bidders;
- bidders awaiting review;
- bidders at limit;
- recent bid activity;
- close-worker warnings;
- notification warnings;
- other operational warnings.

---

### 25. Error and Failure Rules

#### 25.1 Bid transaction failure

If bid placement fails unexpectedly:

- no partial accepted state remains;
- transaction rolls back;
- bidder receives a safe message;
- system logs the error;
- retained bid attempt may be written where safe and useful;
- staff/operator visibility is provided when the issue affects operations.

Bidder-facing message:

```text
We could not safely place your bid. Please refresh the lot and try again.
```

#### 25.2 Close-worker failure

If a lot close operation fails:

- bid-time close enforcement still remains valid;
- read API should display `finalizing` if effective close time has passed;
- system retries where safe;
- stuck finalizing lots are visible to staff/operators;
- failure is logged;
- failure is audited where relevant.

#### 25.3 Notification failure

If an email or notification fails:

- auction-engine state remains valid;
- outcome does not change;
- notification failure is recorded separately;
- staff/operators may retry or investigate.

#### 25.4 Duplicate requests

Duplicate bid requests must not create duplicate accepted bids.

#### 25.5 Stale client state

If a bidder submits a bid from stale lot state:

- server validates against current state;
- bid may be rejected as `BID_TOO_LOW`, `LOT_CLOSED`, or another accurate reason;
- bidder should be shown updated state.

#### 25.6 Lot closes during bid submission

If the bid transaction begins at or after the lot effective close time:

```text
reject LOT_CLOSED
```

If the bid transaction begins before close time and the bid is otherwise valid:

```text
accept bid
apply soft close if required
```

Server time is authoritative.

---

### 26. Required Test Scenarios

The engine must pass these tests before pilot use.

#### 26.1 Basic bid scenarios

- first valid bid is accepted;
- first bid below opening bid is rejected;
- second bidder outbids first bidder;
- bid below next required bid is rejected;
- same bidder raises own bid;
- same-bidder self-raise does not duplicate winning-lot count;
- duplicate bid request does not create duplicate accepted bids;
- stale bid amount is rejected after another bid is accepted.

#### 26.2 Eligibility scenarios

- unauthenticated user cannot bid;
- suspended bidder cannot bid;
- closed bidder account cannot bid;
- unregistered bidder cannot bid;
- bidder who has not accepted terms cannot bid;
- bidder awaiting deposit cannot bid;
- bidder with proof pending review cannot bid;
- bidder with rejected proof cannot bid;
- bidder with verified deposit and approval can bid;
- manually blocked bidder cannot bid;
- manual unblock does not bypass other blockers.

#### 26.3 Winning-lot count scenarios

- bidder gains count when becoming leading bidder;
- old leading bidder loses count when outbid;
- sold lot remains counted;
- passed lot does not count;
- withdrawn lot does not count;
- same-bidder self-raise does not increase count;
- count recalculates after withdrawal;
- count recalculates after pass;
- counts remain correct after repeated outbid/self-raise sequences.

#### 26.4 Limit scenarios

- bidder with zero limit cannot bid;
- bidder below positive limit can bid;
- bidder reaches limit after leading enough lots;
- bidder at limit cannot bid on another lot;
- bidder falls below limit after being outbid;
- bidder becomes eligible again after falling below limit with no blockers;
- manual block prevents automatic re-eligibility;
- staff raises limit and bidder becomes eligible;
- staff lowers limit and bidder becomes restricted;
- unlimited bidder can bid while count is still tracked.

#### 26.5 Lot closing scenarios

- lot closes with no bids and passes;
- lot closes with accepted bid and sells;
- sold lot records winner and final amount;
- sold lot remains counted for winner;
- bid within soft-close window extends lot;
- rejected bid does not trigger soft close;
- duplicate bid replay does not extend soft close again;
- bid at or after effective close time is rejected;
- lot displays as finalizing after effective close time and before worker persistence;
- lot withdrawal stops bidding;
- withdrawn lot recalculates counts.

#### 26.6 Race and consistency scenarios

- two bidders bid nearly simultaneously on same lot;
- only one current leading bidder exists after concurrent bids;
- second bid validates against updated current bid;
- partial transaction failure leaves no accepted bid;
- lot close and bid attempt occur near the same time;
- duplicate requests are idempotent;
- same bidder bids on multiple lots concurrently and cannot exceed limit;
- RLS tenant context prevents cross-tenant reads/writes.

#### 26.7 Audit scenarios

- accepted bid creates audit/activity record;
- retained rejected bid includes reason code;
- limit change is audited;
- manual block is audited;
- manual unblock is audited;
- deposit verification is audited;
- proof rejection is audited;
- lot sold is audited;
- lot passed is audited;
- lot withdrawn is audited;
- close-worker failure is logged/audited where relevant;
- support/operator access is audited.

#### 26.8 Failure visibility scenarios

- close-worker failure surfaces stuck finalizing lot;
- notification failure does not change auction outcome;
- SSE disconnection or stale state is shown safely;
- bid API system error does not create partial accepted bid;
- unusual rejection spike can be detected operationally.

---

### 27. product Engine Definition of Done

AuctionPro engine is ready for pilot only when:

- bid placement is transactionally safe;
- idempotency uses the canonical boundary;
- accepted bid history is durable;
- rejected bid attempts are retained where required;
- lot current bid/current leader cannot corrupt under concurrency;
- same-bidder self-raise does not duplicate count;
- winning-lot counts stay correct;
- concurrent multi-lot bids cannot bypass bidder limits;
- soft close works and rejected bids do not extend close time;
- `finalizing` read state works;
- close worker persists sold/passed outcomes safely;
- withdrawn lots recalculate counts;
- RLS tests prove tenant isolation;
- audit events exist for critical engine actions;
- email outbox is durable and failure-safe;
- staff dashboard shows blockers, limits, finalizing lots, and failures;
- all required test scenarios pass.

---

### 28. Final Engine Statement

AuctionPro's product auction engine must safely run timed online auctions with operational control.

It must accept valid bids, reject invalid bids clearly, track current leading bidders, update winning-lot counts, enforce deposit-backed winning-lot limits, support soft-close behavior, close lots correctly, preserve audit history, and give staff clear visibility into auction activity.

The engine is successful when staff and bidders can trust the answers to these questions:

- who can bid;
- who cannot bid;
- why a bid was accepted;
- why a bid was rejected;
- who is leading;
- what the next required bid is;
- when a lot is closing;
- who won;
- which lots count against each bidder's limit;
- when a bidder has reached their limit;
- which lots are finalizing;
- and what happened during the auction.


## AuctionPro `place_bid(...)` Transaction Specification

**Status:** Proposed detailed transaction design; reconciliation and review remain open.  
**Original document:** AuctionPro `place_bid(...)` Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design

**Navigate:** [request and response](#5-request-contract) · [locking](#9-required-locking-strategy) ·
[transaction flow](#10-canonical-transaction-flow) · [step-by-step rules](#11-step-by-step-rules) ·
[failure handling](#17-system-error-handling) · [tests](#23-required-test-scenarios)

---

### 1. Executive Decision

`place_bid(...)` is the most important correctness boundary in AuctionPro.

Each client installation is single-tenant. Tenant context and RLS in this specification describe
the existing data and authorization boundaries, which remain required.

For the product, bid placement must be implemented as a single PostgreSQL transaction called by the API layer. The API handler authenticates the caller, resolves tenant context, validates the request shape, opens a transaction, sets RLS context with `SET LOCAL`, calls `place_bid(...)`, commits or rolls back, and returns the resulting JSON response.

The database function owns the auction-engine work:

```text
lock the lot's current bidding state
resolve the bidder's auction registration
serialize the bidder registration across lots
validate auction, lot, bidder, registration, deposit, limit, amount, and close-time rules
insert accepted bid history when accepted
insert retained bid-attempt history when rejected where useful
update current lot state
update winning-lot counts on auction_registrations
recalculate readiness for affected registrations
apply soft-close extension where required
write audit events
write email_outbox rows where required
store idempotency result
return a deterministic response
```

The API layer must not reimplement the bid engine through multiple ad hoc SQL calls. AuctionPro's bidding correctness depends on one durable source of truth and one transactional decision point.

---

### 2. Canonical product Decisions Resolved by This Rewrite

This rewrite intentionally resolves ambiguity from the broader spec set.

```text
The bids table stores accepted bids only.
Rejected, duplicate, invalid, and system-error attempts live in bid_attempts when retained.
Bid idempotency is scoped to tenant + auction + lot + auction_registration + idempotency key.
The API supplies bidder_user_id, but the function resolves auction_registration_id.
Winning-lot counts live on auction_registrations, not in a separate winning_lot_counts table.
Same-bidder self-raise is allowed when the registration remains otherwise eligible.
Self-raise does not increase winning-lot count.
Soft close is triggered only by accepted bids.
Server time is authoritative for close-time validation.
Advanced reserve behavior is not part of product place_bid.
No external system is called inside the transaction.
```

---

### 3. Non-Negotiable Engineering Principles

#### 3.1 Correctness before convenience

When AuctionPro cannot safely accept a bid, it must reject the bid with a clear reason rather than guess.

The system must not knowingly show or persist:

```text
wrong current bid
wrong current leading bidder
wrong bidder eligibility state
wrong winning-lot count
wrong final winner
partial accepted bid state
```

#### 3.2 PostgreSQL is the durable source of truth

Accepted bids, current lot state, current leading registration, winning-lot counts, soft-close extensions, audit events, and outbox rows must be recoverable from PostgreSQL.

Do not rely on API or worker process memory, browser state, CloudWatch logs, HTTP responses, Redis, SSE events, WebSockets, or future read models as the source of truth.

#### 3.3 One transaction owns the bid decision

A bid is accepted or rejected inside one database transaction.

A successful accepted bid transaction must leave the database internally consistent. A failed transaction must not leave a partial accepted bid.

#### 3.4 Tenant isolation is mandatory

`place_bid(...)` runs under PostgreSQL Row-Level Security.

Every transaction must set tenant context using `SET LOCAL`:

```sql
begin;
set local app.current_tenant_id = $tenant_id;
set local app.current_actor_user_id = $bidder_user_id;
set local app.current_actor_type = 'bidder';
set local app.current_request_id = $request_id;

select place_bid(...);

commit;
```

Runtime application roles must not bypass RLS and must not own tenant tables.

#### 3.5 Idempotency is mandatory

Every bid request must include an idempotency key.

The same logical bid request must not create multiple accepted bids, even if the bidder double-clicks, the network times out, a server retries, or the frontend retries after an ambiguous response.

---

### 4. API Command Boundary

Bid placement is exposed as:

```http
POST /auctions/{auctionId}/lots/{lotId}/bids
```

#### 4.1 API handler responsibilities

The API handler is responsible for outer application concerns only:

```text
authenticate Cognito JWT
resolve tenant from request host or staff-selected tenant context
authorize bidder access to tenant context
validate request body shape
assign request_id
capture request metadata
open database transaction
set RLS context with SET LOCAL
call place_bid(...)
commit or rollback
return response JSON
```

#### 4.2 API handler must not do

The API handler must not:

```text
manually validate all bid rules through many separate SQL calls
update lot current bid directly
update current leading bidder directly
update winning-lot counts directly
apply soft-close directly
send email directly
call SES directly
publish real-time events directly as the source of truth
```

Notification and integration work must be represented by durable outbox rows written inside the transaction and processed later by workers.

---

### 5. Request Contract

#### 5.1 Request body

```json
{
  "amount": "250.00",
  "idempotencyKey": "3f9abdd5-2c1b-4d56-bd53-e85fd06f4d73"
}
```

#### 5.2 Required request fields

| Field | Required | Notes |
|---|---:|---|
| `amount` | Yes | Decimal amount as a string. Do not use floating point values for money. |
| `idempotencyKey` | Yes | Client-generated UUID or server-issued bid attempt token. |

#### 5.3 Server-supplied context

The API supplies the function with:

```text
tenant_id, resolved outside the request body
auction_id from route
lot_id from route
bidder_user_id from authenticated JWT mapped to users.id
request_id
ip_address
user_agent
request_received_at
```

`tenant_id` must never come from a bidder-supplied field.

---

### 6. Response Contract

A replay confirms the original decision. Stored amounts, leadership and close information describe
that decision and may no longer represent the lot. The planned bidder journey requires a separate
authoritative snapshot for current bid, leadership and next required amount; if freshness cannot be
established, show the position may be out of date, offer retry and disable bidding until restored.
Response names and this contract require review with the implementation; the examples below have
not been reconciled.

The function returns JSONB. The API handler should pass the response through with minimal transformation.

#### 6.1 Accepted response

```json
{
  "status": "accepted",
  "bidId": "uuid",
  "lotId": "uuid",
  "auctionId": "uuid",
  "acceptedAmount": "250.00",
  "currency": "CAD",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "isCurrentLeader": true,
  "previousLeadingRegistrationChanged": true,
  "winningLotCount": {
    "currentLeadingLotCount": 2,
    "soldLotCount": 0,
    "totalWinningLotCount": 2,
    "maxWinningLotLimit": 3,
    "isLimitReached": false,
    "isLimitUnlimited": false
  },
  "softClose": {
    "extended": true,
    "previousEffectiveCloseAt": "2026-07-01T20:59:00Z",
    "effectiveCloseAt": "2026-07-01T21:01:00Z",
    "extensionCount": 1
  },
  "message": "Your bid was accepted."
}
```

#### 6.2 Rejected response

```json
{
  "status": "rejected",
  "reason": "LIMIT_REACHED",
  "message": "You have reached your approved winning-lot limit for this auction.",
  "lotId": "uuid",
  "auctionId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

#### 6.3 Duplicate response

If the same idempotency key is submitted again for the same tenant, auction, lot, and auction registration, return the stored result.

```json
{
  "status": "duplicate",
  "originalStatus": "accepted",
  "bidId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "message": "This bid request was already processed."
}
```

The duplicate response must not mutate lot state, create another accepted bid, increment bid count, change winning-lot counts, trigger soft close, or queue duplicate notifications.

---

### 7. Database Function Signature

Canonical product function:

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

The API passes `p_bidder_user_id`. The function resolves:

```text
bidder_profiles.id
auction_registrations.id
auction_registrations.current_leading_lot_count
auction_registrations.sold_lot_count
auction_registrations.total_winning_lot_count
auction_registrations.max_winning_lot_limit
```

The function must not accept `tenant_id` as an argument. Tenant context comes from `current_setting('app.current_tenant_id')` so RLS and application context remain aligned.

---

### 8. Tables Touched

The transaction may read from:

```text
users
auth_identities, indirectly before the function if needed
bidder_profiles
auctions
lots
auction_registrations
```

The transaction may write to:

```text
bids
bid_attempts
bid_idempotency_keys
lots
auction_registrations
audit_events
email_outbox
```

The transaction must not write directly to:

```text
SES
SQS
EventBridge
WebSockets
external payment systems
external analytics systems
third-party notification APIs
```

---

### 9. Required Locking Strategy

#### 9.1 Lock the lot row

The lot row is the serialization point for bids on the same lot.

```sql
select *
into v_lot
from lots
where tenant_id = current_setting('app.current_tenant_id')::uuid
  and auction_id = p_auction_id
  and id = p_lot_id
for update;
```

This prevents two transactions from simultaneously deciding that two different bidders are the current leader of the same lot.

#### 9.2 Serialize the bidder registration across lots

The lot lock protects one lot. It does not protect the bidder from bidding on multiple lots at the same time and exceeding their winning-lot limit.

After resolving the bidder's auction registration, acquire a transaction-scoped advisory lock:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This serializes bid attempts by the same auction registration across different lots without locking the entire auction.

This lock is mandatory for the product correctness.

#### 9.3 Lock affected registration rows in deterministic order

Affected registrations are:

```text
the new bidder's auction registration
the old leading bidder's auction registration, if different and not null
```

Lock them in deterministic UUID order:

```sql
select *
from auction_registrations
where tenant_id = v_tenant_id
  and id = any(v_affected_registration_ids)
order by id
for update;
```

This protects count updates and reduces deadlock risk.

#### 9.4 Recommended transaction isolation level

Start with:

```text
READ COMMITTED + explicit row locks + bidder-registration advisory locks
```

Do not start with `SERIALIZABLE` unless concurrent stress tests demonstrate anomalies that explicit locks cannot address. `SERIALIZABLE` can create avoidable retry pressure during auction-day traffic.

---

### 10. Canonical Transaction Flow

**Agreed product decision — bid decision time (2026-11-17):** For a new bid, capture one
actual database wall-clock time (`clock_timestamp()`) after acquiring all locks required for the
bid decision and reading the applicable current deadline under the reviewed locking protocol. This
is the bid's decision time. Reject it as `LOT_CLOSED` when that time is at or after the deadline;
a bid waiting for a lock past the deadline is late even if it was submitted earlier. Use the same
decision time to determine soft-close eligibility. A decision made before the deadline may commit
afterward; closing must wait for the transaction and then evaluate its committed state, including
any extension. An idempotent replay returns the original decision and makes no new timing decision
or extension. Record the decision time distinctly from transaction-start timestamps.

This rule is agreed; it is not implemented or verified by this documentation change. Review the
lock order and fresh state across bidding, closing and staff actions, and the applicable deadlines
for lot-level and auction-level trailing close. Review timeouts, retries, database clock monitoring
and deadline-preserving extension configuration. Existing `now()` examples use transaction-start time and do not
implement the agreed rule. Update the transaction specification and implementation together after
review; test contention across the deadline, the exact boundary, delayed commit, soft-close windows,
replays, failure and concurrent closing.

The function should follow this logical sequence:

```text
1. Resolve tenant context from current_setting.
2. Validate raw input amount and idempotency key shape.
3. Resolve active user, bidder profile, and auction registration.
4. Claim or read idempotency record for tenant + auction + lot + registration + key.
5. Lock lot row.
6. Load auction row.
7. Acquire bidder-registration advisory lock.
8. Identify old leading registration.
9. Lock affected registration rows in deterministic order.
10. Validate auction state.
11. Validate lot status.
12. Capture the agreed decision time after all required locks; compare it with the applicable locked deadline.
13. Validate account, registration, terms, deposit, proof, and manual block state.
14. Compute whether the bid would add a counted lot.
15. Validate resulting winning-lot count against the approved limit.
16. Compute next required bid.
17. Validate amount.
18. Insert accepted bid.
19. Update lot current bid/current leader.
20. Update winning-lot counts.
21. Recalculate readiness for affected registrations.
22. Apply soft close if required.
23. Write audit events.
24. Insert email_outbox rows where configured.
25. Store final idempotency response.
26. Return response JSON.
```

Validation that depends on current lot state must happen after the lot lock. In particular, close-time and next-required-bid validation must not be based on stale pre-lock state.

---

### 11. Step-by-Step Rules

#### Step 1: Resolve tenant context

Inside the function:

```sql
v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;
```

If tenant context is missing, invalid, or null:

```text
raise exception
rollback transaction
return system error from API layer
```

This is a programming/configuration failure, not a normal bidder rejection.

#### Step 2: Validate raw input

Reject before deeper processing if:

```text
amount is null
amount <= 0
amount has invalid currency precision
idempotency key is missing
idempotency key is too long
idempotency key has invalid format
```

Recommended rejection codes:

```text
INVALID_AMOUNT
INVALID_CURRENCY_PRECISION
MISSING_IDEMPOTENCY_KEY
INVALID_IDEMPOTENCY_KEY
```

Money must be handled with PostgreSQL `numeric`, not floating point.

#### Step 3: Resolve user, bidder profile, and registration

The bidder must have:

```text
an active users row
a tenant-specific bidder_profiles row
an auction_registrations row for this auction
accepted terms where required
approved or otherwise bid-eligible registration state
```

Reject if:

| Condition | Code |
|---|---|
| User missing or not authenticated | `BIDDER_NOT_LOGGED_IN` |
| User suspended or closed | `BIDDER_ACCOUNT_NOT_ACTIVE` |
| Bidder profile missing | `BIDDER_NOT_REGISTERED` |
| Auction registration missing | `BIDDER_NOT_REGISTERED` |

A bidder account alone never grants permission to bid in every auction.

#### Step 4: Claim or read idempotency record

After resolving `auction_registration_id`, idempotency is scoped as:

```text
tenant_id + auction_id + lot_id + auction_registration_id + idempotency_key
```

Canonical unique constraint:

```sql
create unique index bid_idempotency_keys_unique_idx
on bid_idempotency_keys (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);
```

Recommended implementation pattern:

```text
attempt to insert a processing idempotency record
if insert succeeds, continue processing
if unique conflict occurs, read the existing committed response
return the existing response without mutating state
```

The idempotency record should store:

```text
tenant_id
auction_id
lot_id
auction_registration_id
idempotency_key
request_hash or request metadata hash
result_status
bid_id if accepted
bid_attempt_id if rejected and retained
response_payload
expires_at
created_at
completed_at
```

If the same idempotency key is reused with a materially different request body, return:

```text
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

This prevents accidental reuse of a key for a different amount.

#### Step 5: Lock lot row

Lock by tenant, auction, and lot.

If the lot is not found, return:

```text
LOT_NOT_FOUND
```

For bidder-facing UX, this may be translated to:

```text
This lot is not available.
```

#### Step 6: Load auction row

Load the auction by `tenant_id` and `auction_id`.

Allowed bidding statuses:

```text
open
closing, only if the specific lot is still open and before effective_close_at
```

Reject if:

```text
auction missing
auction is draft
auction is published but not open
auction is closed
auction is archived
now() is before bidding_opens_at
```

Rejection code:

```text
AUCTION_NOT_OPEN
```

#### Step 7: Acquire bidder-registration advisory lock

After resolving the registration and before validating limit state:

```sql
perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));
```

This protects the bidder's limit across simultaneous bids on different lots.

#### Step 8: Lock affected registrations

Determine:

```text
v_new_registration_id = bidder's auction registration
v_old_registration_id = lot.current_leading_registration_id, if any
```

Lock both if they are different. Lock only once for same-bidder self-raise.

#### Step 9: Validate lot status

Reject if:

| Stored lot status | Code |
|---|---|
| `draft` | `LOT_NOT_OPEN` |
| `published` | `LOT_NOT_OPEN` |
| `sold` | `LOT_CLOSED` |
| `passed` | `LOT_CLOSED` |
| `withdrawn` | `LOT_WITHDRAWN` |
| `archived` | `LOT_CLOSED` |

Only `lot.status = 'open'` can accept bids.

#### Step 10: Validate effective close time

The following `now()` example is pending replacement as described in the transaction flow; it
does not satisfy the roadmap decision-time direction.

Server time is authoritative.

Reject if:

```sql
now() >= v_lot.effective_close_at
```

Rejection code:

```text
LOT_CLOSED
```

This check must occur after the lot row lock. A bid that begins processing after the effective close time is rejected even if the close worker has not yet persisted `sold` or `passed`.

#### Step 11: Validate registration eligibility

The registration must be bid-eligible.

Reject if:

| Condition | Code |
|---|---|
| Terms not accepted | `TERMS_NOT_ACCEPTED` |
| Registration pending | `REGISTRATION_PENDING` |
| Registration awaiting review | `REGISTRATION_PENDING` |
| Registration rejected | `REGISTRATION_REJECTED` |
| Registration blocked | `BIDDER_BLOCKED` |
| Manual block active | `BIDDER_BLOCKED` |
| Deposit required but missing | `DEPOSIT_REQUIRED` |
| Proof pending review | `PROOF_PENDING_REVIEW` |
| Proof rejected | `PROOF_REJECTED` |
| Deposit required but not verified | `DEPOSIT_NOT_VERIFIED` |

Manual blocks must never be automatically reversed by bid placement or count recalculation.

#### Step 12: Compute whether the bid adds a counted lot

A counted winning lot is:

```text
an open lot the bidder is currently leading
or a closed sold lot won by the bidder
```

A bid adds a counted lot when:

```text
the lot has no current leading registration
or the current leading registration is different from the bidder's registration
```

A same-bidder self-raise does not add a counted lot.

```sql
v_would_add_count := (
  v_lot.current_leading_registration_id is null
  or v_lot.current_leading_registration_id <> v_new_registration_id
);
```

#### Step 13: Validate winning-lot limit

Canonical fields on `auction_registrations`:

```text
current_leading_lot_count
sold_lot_count
total_winning_lot_count
max_winning_lot_limit
is_limit_unlimited
```

Rules:

```text
unlimited registration:
  track counts but do not block on count

max_winning_lot_limit = 0:
  bidder cannot acquire a counted lot

positive limit:
  bidder may acquire a counted lot only if resulting total count <= limit

same-bidder self-raise:
  allowed while current total count <= positive limit
  rejected if current total count is already above the approved limit
```

Compute:

```sql
v_resulting_total_count :=
  v_registration.total_winning_lot_count
  + case when v_would_add_count then 1 else 0 end;
```

Reject if:

```text
not unlimited
and max_winning_lot_limit = 0
and v_would_add_count = true
→ LIMIT_ZERO

not unlimited
and v_resulting_total_count > max_winning_lot_limit
→ LIMIT_REACHED
```

Important distinction:

```text
Bid validation uses resulting_count > limit to reject.
Readiness display uses current_count >= limit to show limit_reached after acceptance.
```

Example:

```text
Limit = 2
Current count = 1
Bid would add one counted lot
Resulting count = 2
Bid is allowed
After acceptance, readiness may show limit_reached for additional lots
```

#### Step 14: Compute next required bid

product uses fixed minimum increment per lot.

```text
If no current accepted bid:
  next_required_bid = opening_bid_amount

If current accepted bid exists:
  next_required_bid = current_bid_amount + minimum_bid_increment
```

Reject if:

```sql
p_amount < v_next_required_bid
```

Rejection code:

```text
BID_TOO_LOW
```

#### Step 15: Insert accepted bid

Insert only after all validation passes.

The `bids` table stores accepted bids only.

Required accepted bid fields include:

```text
tenant_id
auction_id
lot_id
bidder_profile_id
auction_registration_id
amount
currency
previous_bid_amount
resulting_bid_amount
previous_leading_registration_id
resulting_leading_registration_id
idempotency_key
request_id
submitted_at
accepted_at
```

Accepted bid history must be immutable. Later staff corrections, if ever added, must be separate audited actions, not silent rewrites of accepted bid history.

#### Step 16: Update lot current state

Update:

```text
current_bid_amount
current_leading_bidder_id, if retained for fast reads
current_leading_registration_id
bid_count
updated_at
```

The current leader becomes the bidder's auction registration.

Same-bidder self-raise updates the current amount and bid count but does not change the current leading registration.

#### Step 17: Update winning-lot counts

##### 17.1 Same-bidder self-raise

If `v_old_registration_id = v_new_registration_id`:

```text
do not change current_leading_lot_count
do not change sold_lot_count
do not change total_winning_lot_count
```

##### 17.2 First accepted bid on lot

New bidder gains one current-leading counted lot:

```text
current_leading_lot_count += 1
total_winning_lot_count += 1
```

##### 17.3 New bidder outbids previous bidder

Old bidder loses one current-leading counted lot:

```text
current_leading_lot_count -= 1
total_winning_lot_count -= 1
```

New bidder gains one current-leading counted lot:

```text
current_leading_lot_count += 1
total_winning_lot_count += 1
```

Counts must never go below zero. Use constraints and defensive updates.

#### Step 18: Recalculate readiness for affected registrations

Recalculate readiness for:

```text
new bidder registration
old leading bidder registration, if different
```

Readiness considers:

```text
user status
bidder profile status
auction status
registration status
accepted terms
proof status
deposit status
manual block
max winning-lot limit
is_limit_unlimited
total_winning_lot_count
```

After acceptance:

```text
new bidder may become limit_reached
old bidder may fall below limit and become ready again
manual block must not be automatically reversed
rejected registration must not become ready because of count changes
```

Recommended helper:

```sql
select recalculate_registration_readiness(v_registration_id);
```

#### Step 19: Apply soft close

The `now()` conditions below are pending replacement by the same reviewed decision time used for
the deadline check. The agreed extension base is that decision time, as specified in the engine rules.

Soft close applies only to accepted bids.

Apply soft close when all are true:

```text
auction.soft_close_enabled = true
lot.status = open
bid accepted
now() < lot.effective_close_at
now() >= lot.effective_close_at - soft_close_trigger_seconds
soft_close_max_extensions is null or not reached
```

Agreed behavior: calculate the new deadline from the accepted bid decision time plus the
configured extension. Never move the deadline earlier; the configuration and no-increase case
require technical review.

Example:

```text
current effective close: 2:00:00
bid accepted: 1:59:30
extension: 120 seconds
new effective close: 2:01:30
```

Rejected bids must not extend close time.

#### Step 20: Write audit events

At minimum, accepted bid flow should write audit events for:

```text
bid.accepted
bidder.became_leading_bidder
bidder.outbid, if previous leader changed
winning_lot_count.changed for affected registrations
bidder.limit_reached, if new bidder reaches limit
bidder.fell_below_limit, if old bidder falls below limit
lot.close_extended, if soft close applies
```

Rejected bid flow should write audit events for retained high-value rejections such as:

```text
LIMIT_REACHED
LOT_CLOSED
BIDDER_BLOCKED
DEPOSIT_NOT_VERIFIED
PROOF_PENDING_REVIEW
BID_TOO_LOW during active auction
SYSTEM_ERROR
```

Audit events should include:

```text
tenant_id
auction_id
lot_id
actor_type
actor_user_id
affected_bidder_profile_id
affected_registration_id
action
before_state
after_state
reason
request_id
metadata
created_at
```

#### Step 21: Insert email outbox rows

The bid transaction may insert email outbox rows for:

```text
outbid notification to previous leader
bid accepted confirmation, if product enables it
soft-close extension notification, if product enables it
staff warning, if product enables it
```

product recommendation:

```text
Do not email bidders for every accepted bid by default.
Do queue outbid notification if bidder email alerts are enabled.
Do not let email delivery affect bid acceptance.
```

Email rows are inserted inside the transaction but sent asynchronously later.

#### Step 22: Store final idempotency response

After the final accepted or rejected response is built, update the idempotency row:

```text
result_status
bid_id
bid_attempt_id
response_payload
completed_at
expires_at
```

If the transaction commits but the API response fails to reach the client, the client can retry with the same idempotency key and receive the original result.

---

### 12. Rejection Handling

The `SYSTEM_ERROR` retention item below requires reconciliation with rollback: records written in
the failed transaction roll back. Review safe operational reporting and any separate durable
recording path; do not treat it as a committed business rejection by assumption.

#### 12.1 Rejection principles

A rejected bid must not:

```text
insert an accepted bid
update lot current bid
update current leading registration
update winning-lot counts
trigger soft close
queue outbid notification
create a final winning state
```

A rejected bid may:

```text
insert bid_attempt
write audit_event
store idempotency response
return current bid and next required bid where safe
```

#### 12.2 `bid_attempts` retention policy

Record at least these rejected attempts:

```text
BID_TOO_LOW
LIMIT_ZERO
LIMIT_REACHED
LOT_CLOSED
LOT_WITHDRAWN
BIDDER_BLOCKED
DEPOSIT_NOT_VERIFIED
PROOF_PENDING_REVIEW
PROOF_REJECTED
SYSTEM_ERROR
IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
```

Optionally skip noisy unauthenticated or malformed attempts that are already handled at the API/WAF layer.

#### 12.3 Standard rejection response shape

```json
{
  "status": "rejected",
  "reason": "BID_TOO_LOW",
  "message": "Your bid must be at least the next required bid.",
  "auctionId": "uuid",
  "lotId": "uuid",
  "currentBidAmount": "250.00",
  "nextRequiredBidAmount": "260.00",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

---

### 13. Rejection Reason Matrix

| Condition | Rejection Code | Bidder Message |
|---|---|---|
| User not authenticated | `BIDDER_NOT_LOGGED_IN` | Please log in before bidding. |
| Account suspended/closed | `BIDDER_ACCOUNT_NOT_ACTIVE` | Your account is not currently eligible to bid. |
| No auction registration | `BIDDER_NOT_REGISTERED` | You must register for this auction before bidding. |
| Terms not accepted | `TERMS_NOT_ACCEPTED` | Please accept the auction terms before bidding. |
| Registration pending/review | `REGISTRATION_PENDING` | Your registration is still awaiting approval. |
| Registration rejected | `REGISTRATION_REJECTED` | Your registration was not approved for this auction. |
| Manual block | `BIDDER_BLOCKED` | Your bidding access is currently blocked. Please contact the auction team. |
| Deposit required | `DEPOSIT_REQUIRED` | A deposit is required before you can bid. |
| Deposit not verified | `DEPOSIT_NOT_VERIFIED` | Your deposit has not been verified yet. |
| Proof pending review | `PROOF_PENDING_REVIEW` | Your proof of payment is still under review. |
| Proof rejected | `PROOF_REJECTED` | Your proof of payment was not approved. |
| Limit is zero | `LIMIT_ZERO` | Your bidding limit has not been approved yet. |
| Resulting count exceeds limit | `LIMIT_REACHED` | You have reached your approved winning-lot limit for this auction. |
| Auction not open | `AUCTION_NOT_OPEN` | This auction is not open for bidding. |
| Lot not open | `LOT_NOT_OPEN` | This lot is not open for bidding. |
| Lot already closed | `LOT_CLOSED` | This lot has closed. |
| Lot withdrawn | `LOT_WITHDRAWN` | This lot has been withdrawn. |
| Amount too low | `BID_TOO_LOW` | Your bid must be at least the next required bid. |
| Duplicate request | `DUPLICATE_BID_REQUEST` | This bid request was already processed. |
| Idempotency key reused differently | `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` | This bid request key was already used for a different bid. Please refresh and try again. |
| Unexpected failure | `SYSTEM_ERROR` | We could not safely place your bid. Please refresh and try again. |

The UI may translate these messages, but it must preserve the engine reason code for staff/support visibility.

---

### 14. Same-Bidder Self-Raise

Scenario:

```text
Bidder A currently leads Lot 4 at $100.
Bidder A submits $120.
```

Expected behavior:

```text
accept if amount >= next required bid
accept only if lot is open and before effective_close_at
accept only if registration is still otherwise eligible
do not increase current_leading_lot_count
do not increase total_winning_lot_count
insert accepted bid
update current bid amount
keep same current leading registration
write bid.accepted audit event
do not send outbid notification
apply soft close if inside trigger window
```

A same-bidder self-raise is not a new counted lot.

---

### 15. Concurrent Bid Scenarios

#### 15.1 Two bidders bid the same amount at nearly the same time

Initial state:

```text
current bid = $100
minimum increment = $10
next required = $110
Bidder A submits $110
Bidder B submits $110
```

Expected:

```text
One transaction locks the lot first and accepts $110.
Second transaction waits.
Second transaction resumes.
Next required is now $120.
Second transaction rejects BID_TOO_LOW.
Only one current leader exists.
```

#### 15.2 Second bid is still high enough

Initial state:

```text
current bid = $100
minimum increment = $10
Bidder A submits $110
Bidder B submits $130
```

Expected:

```text
Bidder A accepted first at $110.
Bidder B transaction resumes after the lot lock.
Next required is now $120.
Bidder B's $130 bid is valid.
Bidder B becomes current leader.
Bidder A loses one current-leading counted lot.
Bidder B gains one current-leading counted lot.
```

#### 15.3 Same bidder bids on two lots simultaneously near limit

Initial state:

```text
limit = 2
bidder currently leads 1 lot
bidder submits valid bids on two new lots at the same time
```

Expected with bidder-registration advisory lock:

```text
First transaction accepts, resulting count = 2.
Second transaction waits on the bidder registration advisory lock.
Second transaction resumes.
Resulting count would be 3.
Second transaction rejects LIMIT_REACHED.
```

Without the advisory lock, the bidder can exceed the winning-lot limit under concurrency. The advisory lock is therefore required.

#### 15.4 Duplicate idempotency key under concurrency

Expected:

```text
only one transaction processes the request
subsequent duplicate returns the stored response
no duplicate accepted bid is inserted
no duplicate outbid notification is queued
```

---

### 16. Soft-Close Edge Cases

#### 16.1 Accepted bid inside trigger window

```text
effective close = 2:00:00
trigger window = 120 seconds
extension = 120 seconds
bid accepted at 1:59:00
```

Expected:

```text
bid accepted
effective close becomes 2:01:00
soft_close_extension_count += 1
lot.close_extended audit event written
response softClose.extended = true
```

#### 16.2 Rejected bid inside trigger window

Expected:

```text
bid rejected
effective close unchanged
soft_close_extension_count unchanged
no lot.close_extended audit event
```

#### 16.3 Bid begins processing at or after effective close time

Expected:

```text
reject LOT_CLOSED
do not soft-close
do not update current bid
```

#### 16.4 Max extensions reached

Expected:

```text
bid may still be accepted if before effective close
no additional extension applied
response softClose.extended = false
```

---

### 17. System Error Handling

Unexpected failures must:

```text
roll back the transaction
not insert accepted bid
not update lot state
not update counts
not queue notifications
log structured error
return SYSTEM_ERROR from the API layer when safe
```

If an error occurs after the transaction commits but before the API response reaches the client:

```text
client retries with same idempotency key
server returns the original stored response
no duplicate accepted bid is created
```

This is one of the main reasons idempotency is mandatory.

---

### 18. Pseudocode

```text
function place_bid(...) returns jsonb:

  tenant_id = current_setting('app.current_tenant_id')

  validate amount and idempotency key shape

  resolve active user
  resolve bidder profile
  resolve auction registration

  claim or read idempotency row by:
    tenant + auction + lot + registration + key

  if duplicate found:
    return stored response

  lock lot for update
  load auction

  acquire advisory lock for bidder registration

  identify old leading registration
  lock affected registrations in UUID order

  validate auction status and open time
  validate lot status
  validate effective close time after lot lock
  validate account, registration, terms, proof, deposit, and block state

  compute would_add_count
  compute resulting_total_count
  validate winning-lot limit

  compute next_required_bid
  validate amount

  insert accepted bid
  update lot current state
  update winning-lot counts
  recalculate readiness for affected registrations

  if accepted bid is inside soft-close trigger window:
    extend effective_close_at where allowed
    audit lot.close_extended

  audit bid.accepted and related state changes
  insert email_outbox rows where configured
  store accepted idempotency response

  return accepted response
```

---

### 19. Suggested PL/pgSQL Skeleton

This historical illustration is not an approved implementation: its `now()` deadline and its
registration values read before locking do not establish the reviewed timing and fresh locked state
required for limit decisions. Re-read relevant registration state under the required locks.

This is not final migration SQL. It is a shape for implementation.

```sql
create or replace function place_bid(
  p_auction_id uuid,
  p_lot_id uuid,
  p_bidder_user_id uuid,
  p_amount numeric,
  p_idempotency_key text,
  p_request_id text,
  p_request_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
as $$
declare
  v_tenant_id uuid;
  v_user users%rowtype;
  v_auction auctions%rowtype;
  v_lot lots%rowtype;
  v_bidder bidder_profiles%rowtype;
  v_registration auction_registrations%rowtype;
  v_old_registration_id uuid;
  v_new_registration_id uuid;
  v_bid_id uuid;
  v_bid_attempt_id uuid;
  v_next_required numeric(12,2);
  v_would_add_count boolean;
  v_resulting_count integer;
  v_response jsonb;
  v_should_extend boolean := false;
  v_previous_effective_close_at timestamptz;
  v_new_effective_close_at timestamptz;
begin
  v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id';
  end if;

  if p_amount is null or p_amount <= 0 then
    return reject_bid('INVALID_AMOUNT', ...);
  end if;

  if p_idempotency_key is null or length(p_idempotency_key) > 128 then
    return reject_bid('INVALID_IDEMPOTENCY_KEY', ...);
  end if;

  select *
  into v_user
  from users
  where id = p_bidder_user_id;

  if not found or v_user.status <> 'active' then
    return reject_bid('BIDDER_ACCOUNT_NOT_ACTIVE', ...);
  end if;

  select *
  into v_bidder
  from bidder_profiles
  where tenant_id = v_tenant_id
    and user_id = p_bidder_user_id;

  if not found then
    return reject_bid('BIDDER_NOT_REGISTERED', ...);
  end if;

  select *
  into v_registration
  from auction_registrations
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and bidder_profile_id = v_bidder.id;

  if not found then
    return reject_bid('BIDDER_NOT_REGISTERED', ...);
  end if;

  v_new_registration_id := v_registration.id;

  -- Claim/read idempotency here using tenant + auction + lot + registration + key.
  -- If an existing completed response is found, return it without mutating state.

  select *
  into v_lot
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and id = p_lot_id
  for update;

  if not found then
    return reject_bid('LOT_NOT_FOUND', ...);
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id;

  if not found or v_auction.status not in ('open', 'closing') then
    return reject_bid('AUCTION_NOT_OPEN', ...);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_new_registration_id::text, 0));

  v_old_registration_id := v_lot.current_leading_registration_id;

  -- Lock affected registration rows in deterministic order.

  if v_lot.status = 'withdrawn' then
    return reject_bid('LOT_WITHDRAWN', ...);
  end if;

  if v_lot.status <> 'open' then
    return reject_bid('LOT_NOT_OPEN', ...);
  end if;

  if now() >= v_lot.effective_close_at then
    return reject_bid('LOT_CLOSED', ...);
  end if;

  -- Validate registration, terms, proof, deposit, manual block.

  v_would_add_count := (
    v_lot.current_leading_registration_id is null
    or v_lot.current_leading_registration_id <> v_new_registration_id
  );

  v_resulting_count :=
    v_registration.total_winning_lot_count
    + case when v_would_add_count then 1 else 0 end;

  -- Validate winning-lot limit.

  if v_lot.current_bid_amount is null then
    v_next_required := v_lot.opening_bid_amount;
  else
    v_next_required := v_lot.current_bid_amount + v_lot.minimum_bid_increment;
  end if;

  if p_amount < v_next_required then
    return reject_bid('BID_TOO_LOW', ...);
  end if;

  -- Insert accepted bid, update lot, update counts, recalculate readiness,
  -- apply soft close, write audit/outbox, store idempotency response.

  return v_response;
end;
$$;
```

---

### 20. Helper Functions

Recommended helper functions:

```text
reject_bid(...)
claim_bid_idempotency(...)
complete_bid_idempotency(...)
compute_next_required_bid(...)
recalculate_registration_readiness(...)
insert_audit_event(...)
queue_email_outbox(...)
build_bid_response(...)
```

#### 20.1 `reject_bid(...)`

Should:

```text
build standard rejection JSON
insert bid_attempt when useful
insert audit_event when useful
store idempotency result when registration and valid key are available
return the rejection JSON
```

#### 20.2 `recalculate_registration_readiness(...)`

Should:

```text
evaluate all blockers
set readiness_status
set readiness_blockers
write audit event if readiness materially changed
never clear manual block automatically
```

#### 20.3 `queue_email_outbox(...)`

Should:

```text
insert email_outbox row
use dedupe_key where possible
never send email directly
```

---

### 21. Database Constraints and Indexes Supporting `place_bid(...)`

Recommended constraints and indexes:

```sql
-- Idempotency boundary.
create unique index bid_idempotency_keys_unique_idx
on bid_idempotency_keys (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);

-- Defensive duplicate accepted bid protection.
create unique index bids_idempotency_idx
on bids (
  tenant_id,
  auction_id,
  lot_id,
  auction_registration_id,
  idempotency_key
);

-- Fast bid history lookup.
create index bids_lot_time_idx
on bids (tenant_id, auction_id, lot_id, accepted_at desc);

-- Fast registration lookup.
create unique index auction_registrations_unique_bidder_idx
on auction_registrations (tenant_id, auction_id, bidder_profile_id);

-- Fast current lot lookup.
create index lots_bidding_lookup_idx
on lots (tenant_id, auction_id, id, status);
```

Required defensive checks:

```text
bid amount > 0
opening_bid_amount > 0
minimum_bid_increment > 0
current_bid_amount is null or current_bid_amount > 0
effective_close_at >= scheduled_close_at
current_leading_lot_count >= 0
sold_lot_count >= 0
total_winning_lot_count >= 0
max_winning_lot_limit >= 0 when not null
```

---

### 22. Observability

Every bid attempt should produce structured logs with:

```text
request_id
tenant_id
auction_id
lot_id
bidder_user_id
bidder_profile_id if resolved
auction_registration_id if resolved
idempotency_key hash, not raw key if preferred
attempted_amount
result status
rejection reason
latency_ms
lock_wait_ms if measurable
soft_close_extended
old_leader_changed
```

Do not log proof-of-payment documents, full sensitive metadata, or raw private document paths.

#### 22.1 Metrics

Recommended metrics:

```text
bid.accepted.count
bid.rejected.count by reason
bid.duplicate.count
bid.system_error.count
bid.latency.p50/p95/p99
bid.lock_wait_time
soft_close.extended.count
limit_reached.rejection.count
lot_closed.rejection.count
bid_too_low.rejection.count
```

#### 22.2 Alarms

Recommended alarms:

```text
Bid API p95 latency above pilot threshold
Bid API system errors above threshold
Database deadlock detected
Database lock timeout detected
Unexpected idempotency conflict spike
Unexpected SYSTEM_ERROR spike
```

`LOT_CLOSED`, `LIMIT_REACHED`, and `BID_TOO_LOW` spikes may be informational during auction close windows unless paired with system errors.

---

### 23. Required Test Scenarios

#### 23.1 Basic bid tests

```text
first valid bid accepted
first bid below opening rejected
second bidder outbids first
bid below next required rejected
same bidder self-raises
same-bidder self-raise does not change count
duplicate request returns original result
idempotency key reused with different amount is rejected
stale bid amount rejected after newer bid accepted
```

#### 23.2 Eligibility tests

```text
unregistered bidder cannot bid
terms-not-accepted bidder cannot bid
pending registration cannot bid
proof pending review cannot bid
proof rejected cannot bid
deposit verified + approved bidder can bid
manually blocked bidder cannot bid
suspended user cannot bid
```

#### 23.3 Limit tests

```text
zero limit cannot acquire a counted lot
bidder below positive limit can bid
bidder reaches limit after accepted bid
bidder at limit cannot bid on another lot
bidder can self-raise while exactly at positive limit on the same lot
bidder over lowered limit cannot self-raise until resolved
bidder falls below limit after being outbid
manual block prevents automatic re-eligibility
staff-raised limit restores eligibility after readiness recalculation
staff-lowered limit restricts new counted lots
```

#### 23.4 Race and consistency tests

```text
two bidders bid same amount at same time
only one current leader exists
second bid validates against updated current bid
same bidder bids on two lots simultaneously near limit
duplicate idempotency key under concurrency creates only one accepted bid
partial transaction failure leaves no accepted bid
old and new registration counts remain correct after outbid race
```

#### 23.5 Soft-close tests

```text
accepted bid inside trigger window extends close
rejected bid inside trigger window does not extend close
accepted bid outside trigger window does not extend close
max extension cap is respected
new effective close time returned in response
lot.close_extended audit event written
```

#### 23.6 Audit and outbox tests

```text
bid.accepted audit written
retained bid.rejected audit written
bidder.outbid audit written
winning_lot_count.changed audit written
bidder.limit_reached audit written when applicable
lot.close_extended audit written when applicable
email_outbox row inserted for outbid notification if enabled
email_outbox failure does not affect accepted bid transaction after commit
```

#### 23.7 RLS tests

```text
bidder cannot bid against another tenant's auction
bidder cannot resolve another tenant's lot through guessed UUIDs
bidder cannot use valid auction_id with wrong tenant context
application role cannot bypass RLS
SET LOCAL tenant context clears after transaction
```

---

### 24. Performance Targets for Pilot

Initial non-contractual engineering targets:

```text
p95 place_bid latency under normal pilot load: < 300ms
p99 place_bid latency under pilot stress test: < 750ms
no correctness failures under concurrent bid tests
no duplicate accepted bids under retry tests
no winning-lot limit violations under concurrent multi-lot bid tests
```

Correctness is more important than hitting latency targets during the first pilot. If latency and correctness conflict, preserve correctness and then optimize.

---

### 25. Non-Goals for the product `place_bid(...)`

Proxy/automatic bidding is supported by `place_bid(...)` through the `bidMode: 'proxy'` request
mode and is specified in the implemented Slice 19 bid-engine behavior.

Do not include in product:

```text
sealed bids
buy-now
make-offer
floor bids
live webcast bids
bid cancellation by ordinary staff
reopening closed lots
advanced reserve-price behavior
multi-currency bidding inside one auction
complex bid increment tables
payment capture
automatic deposit verification
```

AuctionPro bid engine is for native timed online auctions with deposit-backed winning-lot limits and staff oversight.

---

### 26. Definition of Done

`place_bid(...)` is not production-ready until all of the following are true:

```text
RLS enabled and tested on all tenant-owned tables touched by place_bid
API transaction wrapper uses SET LOCAL correctly
function does not accept tenant_id as a direct argument
lot row lock implemented
bidder-registration advisory lock implemented
affected registration rows locked in deterministic order
idempotency implemented with canonical boundary
accepted bid insert implemented into bids only
rejected attempt handling implemented through bid_attempts
current lot state update implemented
winning-lot count update implemented
readiness recalculation implemented
soft-close extension implemented
audit events implemented
email_outbox insert implemented where enabled
clear accepted/rejected/duplicate responses implemented
concurrent bid tests pass
limit tests pass
RLS tenant-isolation tests pass
soft-close tests pass
audit tests pass
latency benchmark completed
structured logging and metrics implemented
```

---

### 27. Final Recommendation

Build `place_bid(...)` as the first serious backend milestone after the core schema, RLS policies, and authentication/tenant-resolution foundation are in place.

Do not defer this complexity to the application layer.

The safest product implementation is:

```text
API receives bid request
API authenticates bidder
API resolves tenant context
API authorizes tenant/account relationship
API opens PostgreSQL transaction
API sets RLS context with SET LOCAL
API calls place_bid(...)
PostgreSQL locks lot and registration state
PostgreSQL validates eligibility, amount, limit, and close time
PostgreSQL inserts accepted bid or retained rejected attempt
PostgreSQL updates lot/count/readiness state
PostgreSQL writes audit/outbox/idempotency records
API commits
API returns exact result
```

This design gives AuctionPro the best chance of surviving real auction-day pressure without corrupting bid state, exceeding bidder limits, losing auditability, or confusing staff and bidders.


## AuctionPro Lot Closing Transaction Specification

**Status:** Proposed detailed transaction design; reconciliation and review remain open.  
**Original document:** AuctionPro Lot Closing Transaction Specification  
**Rewritten date:** July 1, 2026  
**Primary audience:** Backend engineering, database engineering, QA, security, SRE, and implementation partners  
**Related documents:** Single-instance client deployment decision; AuctionPro Database Schema and RLS Design; AuctionPro `place_bid(...)` Transaction Specification

**Navigate:** [state and finalizing](#4-lot-state-model) · [worker](#6-worker-architecture) ·
[function boundaries](#8-database-function-boundaries) · [locking](#12-locking-strategy) ·
[outcomes](#14-sold-outcome) · [failure handling](#21-failure-handling) · [tests](#24-required-tests)

---

### 1. Executive Decision

Lot closing is the second major correctness boundary in AuctionPro, after bid placement.

For the product, AuctionPro closes lots through a scheduled server-side worker backed by PostgreSQL transactions. The worker runs frequently, finds due open lots, finalizes each due lot as `sold` or `passed`, updates auction status, recalculates bidder readiness where needed, writes audit events, and creates durable notification outbox rows.

The close worker does **not** decide whether a late bid should be accepted. That decision belongs to `place_bid(...)`. If a bid transaction starts after a lot's effective close time, the bid must be rejected by `place_bid(...)` as `LOT_CLOSED`, regardless of whether the close worker has already persisted the final lot outcome.

This design intentionally separates two concerns:

```text
place_bid(...): real-time bid correctness and close-time enforcement
close_due_lots(...): eventual persistence of final lot outcomes
```

The database remains the durable source of truth for accepted bids, current lot state, final winners, final sale amounts, winning-lot counts, audit events, and email outbox rows.

---

### 2. Canonical product Decisions Resolved by This Rewrite

This rewrite resolves ambiguity from the broader spec set.

```text
The close worker runs once per minute for the product.
The close worker uses database server time, not browser time or worker host time.
The stored lots.status column does not contain finalizing.
FINALIZING is a derived read/display state.
A lot with at least one accepted bid closes as sold.
A lot with no accepted bids closes as passed.
Advanced reserve-price behavior is not part of product lot closing.
Withdrawn is a staff action, not an automatic close-worker outcome.
Winning-lot counts live on auction_registrations.
Sold lots remain counted toward winning-lot limits.
Passed and withdrawn lots do not count toward winning-lot limits.
Close-worker mutations must be RLS-safe and auditable.
The worker role must not receive casual cross-tenant table access.
Notification failure must not change lot outcome.
```

---

### 3. Non-Negotiable Engineering Principles

#### 3.1 Server time is authoritative

AuctionPro must use server-side time for bid close-time enforcement and lot finalization.

The frontend countdown is only a display aid. Browser time, network latency, and client-side timers must not determine whether a bid is accepted or whether a lot is closed.

#### 3.2 PostgreSQL is the durable source of truth

PostgreSQL owns:

```text
accepted bid history
current lot state
final lot outcome
final winner
final sale amount
auction status
winning-lot counts
audit events
email_outbox rows
```

logs, worker process state, HTTP responses, browser state, SSE refresh hints, and future
read models are not the source of truth.

#### 3.3 Closing must be idempotent

The close process must be safe if:

```text
the scheduled worker retries
two worker invocations overlap
a worker times out and retries
support manually retries a close
the same lot is selected more than once
```

Calling the close function twice for the same already-final lot must not double-increment sold counts, double-create winner notifications, or rewrite final outcomes.

#### 3.4 Closing must be visible

If a lot cannot be finalized promptly, staff must be able to see the issue. AuctionPro must not silently leave lots in an ambiguous state.

#### 3.5 Notification failure must not affect auction outcome

Email and notification work is represented by durable `email_outbox` rows. If the email worker fails, the lot remains sold, passed, or withdrawn according to the finalized database state.

---

### 4. Lot State Model

#### 4.1 Stored lot statuses

AuctionPro stored `lots.status` values are:

```text
draft
published
open
sold
passed
withdrawn
archived
```

#### 4.2 Derived display statuses

The read API may return derived display statuses such as:

```text
upcoming
open
closing
finalizing
sold
passed
withdrawn
archived
```

`finalizing` must never be stored in `lots.status`.

#### 4.3 Effective close time

Each lot has:

```text
scheduled_close_at
effective_close_at
soft_close_extension_count
```

For the product:

```text
effective_close_at = the current deadline, initially scheduled_close_at and updated by qualifying accepted bids
```

Only accepted bids may extend `effective_close_at`. Rejected bids, duplicate requests, invalid requests, and system-error attempts must not extend the close time.

---

### 5. Derived `FINALIZING` Behavior

#### 5.1 Definition

The read API must derive `finalizing` when:

```sql
lots.status = 'open'
and database_server_now >= lots.effective_close_at
```

The response should communicate:

```json
{
  "storedStatus": "open",
  "displayStatus": "finalizing",
  "canAcceptBids": false,
  "message": "This lot is closing. Final result is being confirmed."
}
```

#### 5.2 User-facing behavior

During `finalizing`:

```text
bid button is disabled
countdown shows closed/finalizing
SSE updates and snapshot recovery continue; stale state is visible if recovery fails
bid API rejects new bids as LOT_CLOSED
staff dashboard shows finalizing/closing
lot eventually changes to sold, passed, or withdrawn
```

#### 5.3 Why this matters

The worker runs on a one-minute schedule. Therefore, a lot may briefly be stored as:

```text
status = open
now >= effective_close_at
```

The UI must not show that lot as truly open. `FINALIZING` closes this user-experience gap while keeping the stored state simple and durable.

---

### 6. Worker Architecture

**Agreed operating model:** Process one lot per database transaction, with a bounded run able to
process multiple lots. This decision is agreed; implementation, detailed review and release
acceptance remain open. The older batch function and selection examples below do not implement this
contract: exception handling inside one transaction does not independently commit each lot.

- Discover apparently due lots in deterministic, oldest-deadline-first order. Discovery identifies
  candidates, not final decisions or reservations; deadlines and eligibility can change. Use a
  narrow, reviewed database interface and permissions.
- Attempt each candidate at most once per run, including skipped and failed candidates. Continue
  to other candidates and ensure selection makes progress under sustained backlog and overlapping
  workers. Retry unresolved lots in later runs; record safe structured reasons and alert on repeated
  failures and overdue backlog.
- For each lot, acquire the locks required by the reviewed protocol and recheck current auction and
  lot state and applicable deadlines. Commit the final outcome, audit events and notification
  outbox entries together; roll them all back on failure. A retry after another worker has finalized
  the lot must be harmless and must not duplicate outcomes, audit events or notifications.
- Bound each run by its configured work limit and shutdown deadline. Stop taking new work in time
  to finish or roll back the current transaction safely; a later run resumes remaining work.
- Coordinate bidding, closing and relevant staff and auction status changes using one reviewed
  end-to-end locking protocol. Apply the agreed bid decision-time rule: a decision before the
  applicable deadline may commit afterward; a bid decided at or after it is rejected. Closing must
  observe accepted bids and qualifying deadline extensions. The exact lock order and applicable
  deadlines remain subject to review across all affected operations.
- Show due, unfinalized lots as finalizing and reject late bids even if the worker is delayed.
  Monitor backlog count, oldest age and repeated failures. Notification delivery is separate from
  the closing transaction and cannot undo an outcome.

Before implementation, review the selection interface, worker permissions, lock order, deadlines,
timeouts and shutdown behavior. Verify independent commits, safe retries, skipped and repeatedly
failing lots, progress under backlog, overlapping workers, bid contention across the deadline,
extensions, staff mutations, shutdown, audit and outbox consistency, and backlog visibility.

#### 6.1 Schedule

Use:

```text
containerized scheduled close worker
rate: once per minute
PostgreSQL function-backed close process
```

The worker must be safe to run concurrently. Correctness must not depend on there being only one worker invocation. This scheduled server-side work is distinct from prohibited periodic client polling. The container scheduler and operational behavior require review.

#### 6.2 product batch size

Recommended starting batch size:

```text
50 due lots per invocation
```

This is acceptable for pilot usage. Increase only after observing real auction-day traffic and close-worker duration.

#### 6.3 Responsibilities

Each worker run should:

```text
find due open lots
lock a small batch safely
finalize due lots as sold or passed
update winning-lot count components where required
recalculate bidder readiness where required
update auction status where required
write audit events
insert email_outbox rows with dedupe keys
return structured summary metrics
log structured results
```

#### 6.4 Non-responsibilities

The close worker must not:

```text
accept or reject bids
send email directly
call SES directly
call payment processors
call external integrations
perform reserve-price logic in product
change bidder deposit decisions
silently override staff actions
```

---

### 7. RLS-Safe Worker Pattern

#### 7.1 Problem

AuctionPro enforces tenant isolation with PostgreSQL Row-Level Security. Normal request handlers always operate inside one tenant context using `SET LOCAL app.current_tenant_id`.

The existing close worker discovers due lots without a preselected tenant context. Each client
installation is intended to contain one tenant, but this discovery path must not become a
general-purpose bypass path.

#### 7.2 Required pattern

Use a restricted worker entry point.

```text
close worker -> auctionpro_worker DB role -> EXECUTE close_due_lots(...)
```

Rules:

```text
auctionpro_worker must not receive broad direct table DML grants.
auctionpro_worker receives EXECUTE only on approved worker functions.
The due-lot discovery path must return narrow summaries, not arbitrary tenant data.
Tenant-owned mutations must set tenant context before changing rows.
Every final outcome must write audit_events.
Request API roles must not be able to call worker-only functions.
```

#### 7.3 Function ownership

For the existing tenant-unscoped discovery path, `close_due_lots(...)` may be implemented as a carefully reviewed `SECURITY DEFINER` function owned by a no-login database role created specifically for approved system functions.

This is an exception path, not a general RLS bypass model.

Requirements:

```text
function owner is no-login
function has minimal privileges required for due-lot discovery and close mutations
function does not expose arbitrary table rows
function logs request_id and invocation identity
function sets tenant context before tenant-owned mutations
function returns only counts and compact result summaries
application runtime roles cannot execute it
```

Do not implement a broad policy such as:

```text
if app.current_actor_type = 'system' then allow all rows
```

That pattern is too easy to misuse from request handlers.

---

### 8. Database Function Boundaries

#### 8.1 Worker entry point

Recommended worker entry point:

```sql
create function close_due_lots(
  p_limit integer default 50,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer;
```

The historical single-entry-point recommendation above is pending replacement by the reviewed
one-lot-per-transaction interface; it is not a requirement for the requested worker design.

#### 8.2 Tenant-scoped close helper

Recommended tenant-scoped helper:

```sql
create function close_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql;
```

`close_lot(...)` assumes tenant context has already been set:

```sql
set local app.current_tenant_id = '<tenant-id>';
set local app.current_actor_type = 'system_worker';
set local app.current_request_id = '<worker-request-id>';
```

It must not accept `tenant_id` as a normal argument for tenant-scoped mutation.

#### 8.3 Manual staff functions

Manual staff actions use separate functions:

```sql
withdraw_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
```

Optional later:

```sql
manual_pass_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
```

Manual staff actions require authenticated staff authorization and must not be callable by the system worker as a substitute for automatic close behavior.

---

### 9. Due Lot Selection

#### 9.1 Due lot definition

A lot is due for automatic closing when:

```text
lots.status = 'open'
lots.effective_close_at <= database_server_now
```

#### 9.2 Recommended selection query

**Older illustrative example, not the agreed selection contract:** This query alone does not provide
per-run exclusion or progress past repeatedly skipped or failed lots. Review its replacement together
with the complete locking protocol and narrow worker permissions.

Inside the approved worker function:

```sql
select tenant_id, auction_id, id as lot_id
from lots
where status = 'open'
  and effective_close_at <= now()
order by effective_close_at asc, tenant_id asc, auction_id asc, id asc
limit p_limit
for update skip locked;
```

`FOR UPDATE SKIP LOCKED` allows overlapping worker invocations without selecting the same locked lot in the same moment.

#### 9.3 Deterministic ordering

Always use deterministic ordering:

```text
effective_close_at
then tenant_id
then auction_id
then lot_id
```

This improves repeatability and reduces unexpected lock behavior.

---

### 10. `close_due_lots(...)` Behavior

**Older batch example:** The loop below does not independently commit each lot and must not be used
as the agreed one-lot-per-transaction design.

#### 10.1 High-level flow

`close_due_lots(...)` should:

```text
1. Validate p_limit.
2. Assign or accept p_request_id.
3. Select due open lots with row locks.
4. For each selected lot:
   a. set tenant context with SET LOCAL
   b. set actor type to system_worker
   c. call close_lot(...)
   d. collect result
   e. catch and record per-lot failure where possible
5. Return a summary JSON result.
```

#### 10.2 Example result

```json
{
  "status": "completed",
  "requestId": "worker-request-id",
  "processed": 42,
  "sold": 31,
  "passed": 11,
  "skipped": 0,
  "failed": 0
}
```

#### 10.3 Failure isolation

A single problematic lot should not prevent all other due lots from closing, where PostgreSQL exception handling can safely isolate that failure.

For each failed lot, record:

```text
tenant_id
auction_id
lot_id
failure reason
request_id
```

Where possible, insert an `audit_events` row such as `lot.close_failed` or a system operational event. If the transaction context cannot safely write audit history, the worker must at minimum emit structured logs and operational metrics through the reviewed monitoring design.

---

### 11. `close_lot(...)` Behavior

#### 11.1 High-level flow

`close_lot(...)` should:

```text
1. Resolve tenant context from current_setting('app.current_tenant_id').
2. Lock the lot row.
3. Confirm the lot exists.
4. Confirm the lot is still open.
5. Confirm the effective close time has passed.
6. Load and lock the auction row.
7. Determine whether an accepted bid/current leader exists.
8. If a current leader exists, mark the lot sold.
9. If no current leader exists, mark the lot passed.
10. Recalculate affected winning-lot counts and readiness.
11. Insert audit events.
12. Insert email_outbox rows.
13. Update auction status if applicable.
14. Return deterministic JSON.
```

#### 11.2 Tenant context

The function must fail as a programming/configuration error if tenant context is missing.

```sql
v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;
```

If missing, raise an exception. Do not silently close a lot without tenant context.

---

### 12. Locking Strategy

#### 12.1 Lot lock

```sql
select *
into v_lot
from lots
where tenant_id = current_setting('app.current_tenant_id')::uuid
  and auction_id = p_auction_id
  and id = p_lot_id
for update;
```

This prevents simultaneous finalization or conflicting staff actions from mutating the same lot at the same time.

#### 12.2 Auction lock

Lock the auction row before updating auction status:

```sql
select *
into v_auction
from auctions
where tenant_id = v_tenant_id
  and id = p_auction_id
for update;
```

#### 12.3 Registration lock and advisory lock

If the lot has a current leading auction registration, acquire a transaction-scoped advisory lock before changing that registration's counts.

```sql
perform pg_advisory_xact_lock(
  hashtextextended(v_lot.current_leading_auction_registration_id::text, 0)
);
```

Then lock the registration row:

```sql
select *
into v_winner_registration
from auction_registrations
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id
for update;
```

This keeps lot closing consistent with `place_bid(...)`, which also serializes bidder-registration count changes across lots.

#### 12.4 Lock order

**Illustrative, pending end-to-end review:** Do not assume this order is safe across bids, closing
and staff mutations until the shared locking protocol has been reviewed.

Use this order:

```text
1. lot row
2. auction row
3. affected registration advisory lock, if any
4. affected registration row, if any
```

Do not update counts without locking the affected registration.

---

### 13. Skip Conditions

`close_lot(...)` must be idempotent and return structured skip reasons.

#### 13.1 Lot not found

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_FOUND"
}
```

#### 13.2 Lot already final

If `lots.status` is one of:

```text
sold
passed
withdrawn
archived
```

Return:

```json
{
  "status": "skipped",
  "reason": "LOT_ALREADY_FINAL",
  "lotStatus": "sold"
}
```

#### 13.3 Lot not open

If the lot is `draft` or `published`, return:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_OPEN",
  "lotStatus": "published"
}
```

#### 13.4 Lot not due

If the effective close time has not passed:

```json
{
  "status": "skipped",
  "reason": "LOT_NOT_DUE",
  "effectiveCloseAt": "2026-07-01T21:01:00Z"
}
```

---

### 14. Sold Outcome

#### 14.1 Sold condition

For the product, a lot closes as sold when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is not null
lot.current_leading_bidder_profile_id is not null
lot.current_leading_auction_registration_id is not null
```

AuctionPro does not enforce hidden reserve-price rules. If future reserve behavior is added, it must be specified as a separate engine enhancement with bidder-facing behavior, audit rules, and tests.

#### 14.2 Sold mutation

```sql
update lots
set
  status = 'sold',
  final_winner_bidder_profile_id = current_leading_bidder_profile_id,
  final_winner_auction_registration_id = current_leading_auction_registration_id,
  final_sale_amount = current_bid_amount,
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

#### 14.3 Count behavior for sold lots

Before close:

```text
current_leading_lot_count includes this lot
sold_lot_count does not include this lot
total_winning_lot_count includes this lot
```

After close:

```text
current_leading_lot_count decreases by 1
sold_lot_count increases by 1
total_winning_lot_count remains unchanged
```

Recommended update pattern:

```sql
update auction_registrations
set
  current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
  sold_lot_count = sold_lot_count + 1,
  total_winning_lot_count = greatest(current_leading_lot_count - 1, 0) + sold_lot_count + 1,
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id;
```

A sold lot remains counted toward the winning bidder's limit.

#### 14.4 Readiness after sold

After a lot is sold, recalculate readiness for the winning registration.

The winner may:

```text
remain ready if under limit
remain limit_reached if already at limit
become limit_reached if this sold lot keeps them at limit
remain blocked if manually blocked
remain rejected/account_issue if another blocker exists
```

Manual blocks and account issues must not be cleared automatically by lot closing.

#### 14.5 Sold audit events

Insert audit events such as:

```text
lot.sold
winning_lot_count.changed, if count components changed
bidder.limit_reached, if readiness changes to limit_reached
auction.closing, if auction status changes to closing
auction.closed, if auction status changes to closed
```

Example `lot.sold` event payload:

```json
{
  "action": "lot.sold",
  "actorType": "system_worker",
  "auctionId": "uuid",
  "lotId": "uuid",
  "bidderProfileId": "uuid",
  "auctionRegistrationId": "uuid",
  "beforeState": {
    "status": "open",
    "currentBidAmount": "250.00",
    "currentLeadingAuctionRegistrationId": "uuid"
  },
  "afterState": {
    "status": "sold",
    "finalWinnerAuctionRegistrationId": "uuid",
    "finalSaleAmount": "250.00"
  }
}
```

#### 14.6 Sold email outbox rows

Insert durable outbox rows for:

```text
winning bidder notification
optional staff activity notification
auction closed summary, if this lot closes the auction
```

Use deterministic dedupe keys:

```text
lot_sold_winner:{tenant_id}:{auction_id}:{lot_id}:{auction_registration_id}
auction_closed_summary:{tenant_id}:{auction_id}
```

---

### 15. Passed Outcome

#### 15.1 Passed condition

For automatic product closing, a lot closes as passed when:

```text
lot.status = 'open'
lot.effective_close_at <= database_server_now
lot.current_bid_amount is null
lot.current_leading_bidder_profile_id is null
lot.current_leading_auction_registration_id is null
```

#### 15.2 Passed mutation

```sql
update lots
set
  status = 'passed',
  final_winner_bidder_profile_id = null,
  final_winner_auction_registration_id = null,
  final_sale_amount = null,
  passed_reason = 'no_accepted_bids',
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

#### 15.3 Count behavior for automatic passed lots

For automatic close with no accepted bids:

```text
there should be no current leading registration
there should be no winning-lot count update
```

If the system finds a current leading registration but no current bid amount, treat that as an integrity error rather than guessing.

#### 15.4 Passed audit events

Insert:

```text
lot.passed
auction.closing, if auction status changes to closing
auction.closed, if auction status changes to closed
```

#### 15.5 Passed notifications

For the product, do not notify all bidders when a lot passes with no bids by default.

Recommended product outbox behavior:

```text
optional staff activity notification for watched/important lots
auction closed summary, if this lot closes the auction
```

---

### 16. Withdrawn Outcome

#### 16.1 Definition

`withdrawn` is a staff-controlled final outcome. It is not produced by the scheduled close worker.

A withdrawn lot:

```text
stops accepting bids immediately
does not count toward any bidder's winning-lot limit
requires a staff reason
is visible to bidders as withdrawn
preserves bid history for audit/reporting
must be audited
```

#### 16.2 Function signature

```sql
create function withdraw_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_staff_user_id uuid,
  p_reason text
)
returns jsonb
language plpgsql;
```

#### 16.3 Authorization

Allowed product roles:

```text
account_owner
auction_manager
```

Optional later:

```text
support_operator with explicit audited support access
```

The function must verify staff authorization inside the tenant context. Do not rely on the frontend to enforce this.

#### 16.4 Validation

Reject if:

```text
staff user is not authorized
reason is missing or blank
lot is already sold, passed, withdrawn, or archived
auction is archived
```

#### 16.5 Locking

`withdraw_lot(...)` must lock:

```text
lot row
affected auction row
current leading auction registration, if any
```

If a current leading registration exists, acquire the same transaction-scoped advisory lock used by `place_bid(...)` and `close_lot(...)` before changing counts.

#### 16.6 Mutation

```sql
update lots
set
  status = 'withdrawn',
  withdrawn_reason = p_reason,
  finalized_at = now(),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = p_lot_id;
```

product reporting policy:

```text
retain current_bid_amount for audit/reporting
retain accepted bid history
set status = withdrawn
do not count withdrawn lot toward bidder limits
```

#### 16.7 Count behavior

If the withdrawn lot had a current leading auction registration:

```sql
update auction_registrations
set
  current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
  total_winning_lot_count = greatest(total_winning_lot_count - 1, 0),
  updated_at = now()
where tenant_id = v_tenant_id
  and auction_id = p_auction_id
  and id = v_lot.current_leading_auction_registration_id;
```

Then recalculate readiness.

A bidder may become eligible again if the withdrawn lot caused them to fall below their limit and no other blocker exists. Manual blocks must not be automatically reversed.

#### 16.8 Audit events

Insert:

```text
lot.withdrawn
winning_lot_count.changed, if a current leader existed
bidder.fell_below_limit, if readiness changes accordingly
auction.closed, if this withdrawal closes the auction
```

#### 16.9 Outbox rows

Optional product notifications:

```text
notify current leading bidder that the lot was withdrawn
notify staff activity feed
auction closed summary, if this withdrawal closes the auction
```

Use deterministic dedupe keys:

```text
lot_withdrawn:{tenant_id}:{auction_id}:{lot_id}
```

---

### 17. Manual Pass Outcome

#### 17.1 product recommendation

Do not implement manual pass unless a pilot auctioneer requires it.

Automatic pass with no accepted bids is part of product. Manual pass after bidding has occurred is a staff correction workflow and needs extra policy clarity.

#### 17.2 If implemented

Manual pass must:

```text
require account_owner or auction_manager authorization
require a reason
lock the lot
lock and advisory-lock affected registration if a current leader exists
set status = passed
set passed_reason
remove the lot from current-leading count if needed
not increase sold_lot_count
recalculate readiness
write audit_events
write optional outbox rows
```

A manual pass after accepted bids is an operational override and must be highly visible in staff audit history.

---

### 18. Auction Status Updates

#### 18.1 Auction closing state

Set auction status to `closing` when:

```text
auction.status = 'open'
and at least one lot is final
and at least one lot remains open/finalizing
```

The planned close time passing alone does not trigger `closing`. If the first lot is also the last, transition directly to `closed` once all required outcomes are final. A lot past its deadline awaiting finalization cannot accept bids, even before the status transition is persisted.

#### 18.2 Auction closed condition

Set auction status to `closed` when all published/open lots are final:

```text
sold
passed
withdrawn
archived
```

Recommended query shape:

```sql
select not exists (
  select 1
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and status in ('published', 'open')
)
into v_all_lots_final;
```

Then:

```sql
update auctions
set
  status = 'closed',
  closed_at = coalesce(closed_at, now()),
  updated_at = now()
where tenant_id = v_tenant_id
  and id = p_auction_id
  and status <> 'closed';
```

#### 18.3 Auction audit and outbox

When auction status changes, insert:

```text
auction.closing
auction.closed
```

When auction closes, insert an outbox row for:

```text
staff auction closed summary
optional bidder won-lots summary
```

Use dedupe key:

```text
auction_closed_summary:{tenant_id}:{auction_id}
```

---

### 19. Data Integrity Rules

#### 19.1 Sold lot integrity

For `lots.status = 'sold'`:

```text
final_winner_bidder_profile_id must not be null
final_winner_auction_registration_id must not be null
final_sale_amount must not be null
final_sale_amount must equal current_bid_amount at finalization
finalized_at must not be null
```

#### 19.2 Passed lot integrity

For `lots.status = 'passed'`:

```text
final_winner_bidder_profile_id must be null
final_winner_auction_registration_id must be null
final_sale_amount must be null
passed_reason should not be null
finalized_at must not be null
```

#### 19.3 Withdrawn lot integrity

For `lots.status = 'withdrawn'`:

```text
withdrawn_reason must not be null
withdrawn lots must not count toward bidder limits
finalized_at must not be null
```

#### 19.4 Count integrity

For every auction registration:

```text
current_leading_lot_count >= 0
sold_lot_count >= 0
total_winning_lot_count = current_leading_lot_count + sold_lot_count
```

For the product, enforce these in transaction functions and automated tests. Add database constraints where practical.

---

### 20. Email Outbox Rules

#### 20.1 No direct email inside close transaction

`close_lot(...)`, `withdraw_lot(...)`, and `manual_pass_lot(...)` must not call SES or any external email service.

They insert durable `email_outbox` rows only.

#### 20.2 Dedupe keys are required

Every close-generated notification must have a deterministic dedupe key so retries do not create duplicates.

Examples:

```text
lot_sold_winner:{tenant_id}:{auction_id}:{lot_id}:{auction_registration_id}
lot_withdrawn:{tenant_id}:{auction_id}:{lot_id}
auction_closed_summary:{tenant_id}:{auction_id}
```

#### 20.3 Notification failure behavior

If an email fails:

```text
lot outcome remains unchanged
winner remains recorded
email_outbox row moves to retrying or failed
staff dashboard may show failed notification state
worker retries according to email_outbox policy
```

---

### 21. Failure Handling

#### 21.1 Worker failure

If the close worker fails:

```text
do not corrupt auction state
log structured error
retry safely on next scheduled run
surface stuck finalizing lots to staff
write audit event where possible
emit operational metrics through the reviewed monitoring design
```

#### 21.2 Stuck finalizing detection

Create a dashboard query/metric for:

```sql
select tenant_id, auction_id, id as lot_id, effective_close_at
from lots
where status = 'open'
  and effective_close_at < now() - interval '2 minutes';
```

Staff-facing warning:

```text
This lot appears to be stuck finalizing. AuctionPro is retrying the close process.
```

#### 21.3 Alarms

Recommended alarms:

```text
close worker invocation failure
lots stuck finalizing > 2 minutes
lots stuck finalizing > 5 minutes critical
close worker database lock timeout/deadlock
email outbox backlog for winner notifications
auction status stuck closing too long
```

#### 21.4 Manual support recovery

Platform support may need an audited recovery function:

```sql
admin_retry_close_lot(
  p_tenant_id uuid,
  p_auction_id uuid,
  p_lot_id uuid,
  p_support_user_id uuid,
  p_reason text
)
```

Requirements:

```text
explicit platform support authorization
explicit tenant selection
mandatory reason
support.accessed audit event
close retry audit event
same close_lot correctness path
```

Do not create an unaudited admin bypass.

---

### 22. Pseudocode: `close_lot(...)`

```text
function close_lot(auction_id, lot_id, request_id):

  tenant_id = current_setting('app.current_tenant_id')

  if tenant_id missing:
    raise configuration error

  lock lot for update

  if lot not found:
    return skipped LOT_NOT_FOUND

  if lot.status in sold/passed/withdrawn/archived:
    return skipped LOT_ALREADY_FINAL

  if lot.status != open:
    return skipped LOT_NOT_OPEN

  if database_now < lot.effective_close_at:
    return skipped LOT_NOT_DUE

  lock auction

  if lot has current_bid_amount
     and current_leading_bidder_profile_id
     and current_leading_auction_registration_id:

       advisory-lock winner auction registration
       lock winner auction registration

       mark lot sold
       set final winner fields
       set final sale amount
       move count from current_leading to sold
       recalculate winner readiness
       audit lot.sold
       audit count/readiness changes as needed
       queue winning bidder notification

       result = sold

  else if lot has no current bid and no current leader:

       mark lot passed
       set passed_reason = no_accepted_bids
       audit lot.passed

       result = passed

  else:

       raise integrity error

  update auction status:
       if all lots final -> closed
       else if auction is open and a lot has become final -> closing

  insert auction status audit/outbox rows if status changed

  return result
```

---

### 23. Illustrative SQL Skeleton

This skeleton is illustrative. It is not final migration SQL.

```sql
create or replace function close_lot(
  p_auction_id uuid,
  p_lot_id uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_tenant_id uuid;
  v_lot lots%rowtype;
  v_auction auctions%rowtype;
  v_winner_registration auction_registrations%rowtype;
  v_all_lots_final boolean;
  v_result jsonb;
begin
  v_tenant_id := current_setting('app.current_tenant_id', true)::uuid;

  if v_tenant_id is null then
    raise exception 'missing app.current_tenant_id';
  end if;

  select *
  into v_lot
  from lots
  where tenant_id = v_tenant_id
    and auction_id = p_auction_id
    and id = p_lot_id
  for update;

  if not found then
    return jsonb_build_object('status', 'skipped', 'reason', 'LOT_NOT_FOUND');
  end if;

  if v_lot.status in ('sold', 'passed', 'withdrawn', 'archived') then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_ALREADY_FINAL',
      'lotStatus', v_lot.status
    );
  end if;

  if v_lot.status <> 'open' then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_OPEN',
      'lotStatus', v_lot.status
    );
  end if;

  if now() < v_lot.effective_close_at then
    return jsonb_build_object(
      'status', 'skipped',
      'reason', 'LOT_NOT_DUE',
      'effectiveCloseAt', v_lot.effective_close_at
    );
  end if;

  select *
  into v_auction
  from auctions
  where tenant_id = v_tenant_id
    and id = p_auction_id
  for update;

  if v_lot.current_bid_amount is not null
     and v_lot.current_leading_bidder_profile_id is not null
     and v_lot.current_leading_auction_registration_id is not null then

    perform pg_advisory_xact_lock(
      hashtextextended(v_lot.current_leading_auction_registration_id::text, 0)
    );

    select *
    into v_winner_registration
    from auction_registrations
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id
    for update;

    if not found then
      raise exception 'current leading auction registration not found for lot %', p_lot_id;
    end if;

    update lots
    set
      status = 'sold',
      final_winner_bidder_profile_id = v_lot.current_leading_bidder_profile_id,
      final_winner_auction_registration_id = v_lot.current_leading_auction_registration_id,
      final_sale_amount = v_lot.current_bid_amount,
      finalized_at = now(),
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    update auction_registrations
    set
      current_leading_lot_count = greatest(current_leading_lot_count - 1, 0),
      sold_lot_count = sold_lot_count + 1,
      total_winning_lot_count = greatest(current_leading_lot_count - 1, 0) + sold_lot_count + 1,
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = v_lot.current_leading_auction_registration_id;

    perform recalculate_registration_readiness(
      p_auction_id := p_auction_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id
    );

    perform insert_audit_event(
      p_action := 'lot.sold',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_bidder_profile_id := v_lot.current_leading_bidder_profile_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id,
      p_before_state := to_jsonb(v_lot),
      p_after_state := jsonb_build_object(
        'status', 'sold',
        'finalWinnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
        'finalSaleAmount', v_lot.current_bid_amount
      )
    );

    perform queue_email_outbox(
      p_template_key := 'winning_bidder_notification',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_auction_registration_id := v_lot.current_leading_auction_registration_id,
      p_dedupe_key :=
        'lot_sold_winner:' || v_tenant_id::text || ':' ||
        p_auction_id::text || ':' || p_lot_id::text || ':' ||
        v_lot.current_leading_auction_registration_id::text
    );

    v_result := jsonb_build_object(
      'status', 'sold',
      'lotId', p_lot_id,
      'winnerBidderProfileId', v_lot.current_leading_bidder_profile_id,
      'winnerAuctionRegistrationId', v_lot.current_leading_auction_registration_id,
      'finalSaleAmount', v_lot.current_bid_amount
    );

  elsif v_lot.current_bid_amount is null
     and v_lot.current_leading_bidder_profile_id is null
     and v_lot.current_leading_auction_registration_id is null then

    update lots
    set
      status = 'passed',
      final_winner_bidder_profile_id = null,
      final_winner_auction_registration_id = null,
      final_sale_amount = null,
      passed_reason = 'no_accepted_bids',
      finalized_at = now(),
      updated_at = now()
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and id = p_lot_id;

    perform insert_audit_event(
      p_action := 'lot.passed',
      p_auction_id := p_auction_id,
      p_lot_id := p_lot_id,
      p_before_state := to_jsonb(v_lot),
      p_after_state := jsonb_build_object(
        'status', 'passed',
        'reason', 'no_accepted_bids'
      )
    );

    v_result := jsonb_build_object(
      'status', 'passed',
      'lotId', p_lot_id,
      'reason', 'no_accepted_bids'
    );

  else
    raise exception 'inconsistent lot current leader state for lot %', p_lot_id;
  end if;

  select not exists (
    select 1
    from lots
    where tenant_id = v_tenant_id
      and auction_id = p_auction_id
      and status in ('published', 'open')
  )
  into v_all_lots_final;

  if v_all_lots_final then
    update auctions
    set
      status = 'closed',
      closed_at = coalesce(closed_at, now()),
      updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id
      and status <> 'closed';

    perform insert_audit_event(
      p_action := 'auction.closed',
      p_auction_id := p_auction_id,
      p_before_state := jsonb_build_object('status', v_auction.status),
      p_after_state := jsonb_build_object('status', 'closed')
    );

    perform queue_email_outbox(
      p_template_key := 'auction_closed_staff_summary',
      p_auction_id := p_auction_id,
      p_dedupe_key := 'auction_closed_summary:' || v_tenant_id::text || ':' || p_auction_id::text
    );

  elsif v_auction.status = 'open' then
    update auctions
    set status = 'closing', updated_at = now()
    where tenant_id = v_tenant_id
      and id = p_auction_id
      and status = 'open';

    perform insert_audit_event(
      p_action := 'auction.closing',
      p_auction_id := p_auction_id,
      p_before_state := jsonb_build_object('status', 'open'),
      p_after_state := jsonb_build_object('status', 'closing')
    );
  end if;

  return v_result;
end;
$$;
```

---

### 24. Required Tests

#### 24.1 Automatic close tests

```text
lot with no bids closes as passed
lot with accepted bid closes as sold
sold lot records final winner bidder profile
sold lot records final winner auction registration
sold lot records final sale amount
sold lot remains counted for winner
passed lot does not count for any bidder
close_lot is idempotent if called twice
not-yet-due lot is skipped
already withdrawn lot is skipped
bid after effective close time is rejected by place_bid
```

#### 24.2 Count tests

```text
open leading lot count moves to sold count
total winning-lot count remains stable when sold
total winning-lot count decreases when withdrawn
current-leading count decreases when withdrawn
readiness recalculates after sold
readiness recalculates after withdrawn
manual block remains respected after readiness recalculation
```

#### 24.3 Finalizing tests

```text
open lot before effective close displays open
open lot after effective close displays finalizing
finalizing lot cannot accept bids
finalizing lot becomes sold after worker finalizes
finalizing lot becomes passed after worker finalizes
staff dashboard warns if finalizing too long
```

#### 24.4 Soft-close interaction tests

```text
accepted bid inside soft-close window extends effective close
close worker does not close before extended effective close
close worker closes after extended effective close
rejected bid does not extend close
duplicate bid request does not extend close again
max extension cap is respected
```

#### 24.5 RLS and worker tests

```text
request API role cannot execute close_due_lots
worker role can execute close_due_lots
worker role cannot perform arbitrary tenant table reads
close_due_lots returns narrow summaries only
close_lot fails without tenant context
close_lot cannot close a lot from a different tenant context
```

#### 24.6 Withdrawal tests

```text
authorized account owner can withdraw open lot
authorized auction manager can withdraw open lot
unauthorized staff cannot withdraw lot
withdrawal requires reason
withdrawn lot cannot accept bids
withdrawn lot does not count toward limit
current leader count recalculates after withdrawal
withdrawal audit event is written
optional notification outbox row is written
```

#### 24.7 Auction status tests

```text
auction moves from open to closing when some lots final and some remain open
auction remains closing while extended lots remain open
auction moves to closed when all lots are final
auction.closed audit event is written
auction closed summary outbox row is written once
```

#### 24.8 Failure tests

```text
worker crash before commit leaves lot unchanged
worker retry closes lot safely
duplicate worker invocation does not double-close
database lock contention does not corrupt state
email failure does not change sold/passed/withdrawn outcome
stuck finalizing warning appears
```

---

### 25. Observability

#### 25.1 Structured logs

The close worker should log:

```text
request_id
worker invocation id
tenant_id
auction_id
lot_id
effective_close_at
result: sold/passed/skipped/failed
winner_bidder_profile_id if sold
winner_auction_registration_id if sold
final_sale_amount if sold
duration_ms
error reason if failed
```

#### 25.2 Metrics

Recommended metrics:

```text
lots.close.processed.count
lots.closed.sold.count
lots.closed.passed.count
lots.close.skipped.count
lots.close.failed.count
lots.finalizing.stuck.count
auctions.closed.count
lots.withdrawn.count
close_worker.duration_ms
```

#### 25.3 Staff dashboard indicators

Staff should be able to see:

```text
lots currently finalizing
lots stuck finalizing
close worker health
email outbox failures for winner notifications
auction status: open, closing, closed
recent close failures
```

---

### 26. product Definition of Done

Lot closing is product-ready only when:

```text
place_bid rejects bids after effective close time
read API derives finalizing correctly
automatic close worker runs every minute
close_due_lots is callable only by the worker role
close_lot is idempotent
sold outcome is correct and audited
passed outcome is correct and audited
withdraw_lot is authorized and audited
winning-lot counts remain consistent
readiness recalculates correctly
auction status updates correctly
email_outbox rows use deterministic dedupe keys
notification failure does not affect outcomes
stuck finalizing alerts exist
RLS tests prove cross-tenant closing cannot occur from request roles
concurrency tests prove duplicate workers cannot corrupt state
```
