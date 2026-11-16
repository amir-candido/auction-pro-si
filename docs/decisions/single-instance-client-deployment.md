# Single-instance client deployment direction

Status: architecture direction agreed by the user, 2026-11-14. Detailed infrastructure, security
and operational reviews remain required before
implementation. This decision is not approval to deploy or a production-readiness claim. The
existing dev stack and integration proposal describe different environments and must not be
relabeled as this design.

## Decision and historical context

AuctionPro is a single-tenant auction web app. The user agreed on a provider-operated EC2 instance
and separate PostgreSQL database per client, with one tenant provisioned in each installation.
This replaces the former ADR-001 deployment topology (CloudFront/S3, API Gateway, Lambda, RDS,
RDS Proxy and EventBridge scheduling) for these installations only, including its prohibition on
separate client databases. It does not authorize removing tenant isolation. The former ADR's
product, authentication, transaction, RLS, audit, privacy, observability and scope requirements
remain applicable in AGENTS.md and the relevant canonical specifications. Its topology is not an
approved deployment plan for this repository. The production WAF and edge-security posture remains
unresolved; it must be addressed in infrastructure and security review.

## Product and ownership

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

## Deployment topology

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

## Correctness and worker operation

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

## Recovery and operations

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

## Cost and capacity

The user's infrastructure budget target is $50 per client per month, excluding the user's time.
The prior $50-$100 USD per client per month was a rough low-usage planning range, not a quote or
guarantee. Re-estimate against the $50 target from a concrete topology in the intended region: EC2,
CPU credits, public IPv4, EBS, backup/WAL storage and requests, S3 proof storage and requests,
Cognito, SES, DNS, monitoring, egress, deployment and restore resources, and shared-service
allocation. Include operator time and the cost of running multiple clients. No assumption is made
that the disposable dev account is authorized for real clients. Set a named owner, budget and
alerts. Evaluate ARM `t4g.medium` (2 vCPU, 4 GiB) as a starting candidate, checking image
compatibility, CPU credits and cost. Select instance size only after representative concurrent
bidding, SSE delivery, closing and backup load tests; do not advertise a capacity or recovery target before measurement.
The user expects very low initial client and bidder numbers and expects to increase instance size
as needed. No specific concurrency or capacity commitment has been established.

## Migration and release gates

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

## Decisions still needed

1. Production account and region, client isolation and resource ownership; dev account approval is
   not production approval.
2. Customer/domain onboarding, identity-pool layout, sender identity, document and backup isolation,
   provider access, data export, retention and offboarding. Export and retention are deferred.
3. Acceptable data loss and recovery time, support availability, incident procedures, backup
   retention and who pays for recovery and restores.
4. Peak load assumptions, feasibility of the $50 per-client infrastructure target, monitoring/alert
   recipients and sizing.
5. Exact network, TLS, trusted host/CORS/callback design, instance credential delivery, worker
   adapters, deployment/update mechanism and SSE failure behavior.
6. Staged infrastructure/security review and a bounded implementation plan before implementation.

## Implementation sequence

This sequence is planning guidance, not authorization to implement or deploy. Current work and
its task file are identified in `docs/CURRENT_STATUS.md`; use synthetic data until release gates
are met. Detailed tasks and exit criteria should be written just in time.

1. The direction is agreed and the initial application gaps are inventoried in
   `docs/decisions/single-instance-extraction-inventory.md`. Establish a verified local baseline.
2. Review client isolation, onboarding, domains, identities, provider access and resource ownership;
   validate the app, migrator and worker roles and tenant-sensitive negative cases.
3. Adapt and verify close and email workers, including scheduling, overlap, retries and failure
   visibility. Implement reviewed SSE recovery and bounded broadcast events; resolve SES delivery separately.
4. Connect and verify staff and bidder journeys incrementally, including authentication, browser
   authorization, accessibility and private proof access.
5. Review non-production infrastructure, security and full per-client cost. Define operating,
   backup, restore and incident procedures and agree recovery targets before real auctions.
6. With separate authorization, deploy and verify a synthetic environment; rehearse recovery,
   upgrades, alerts and representative load. Complete migration review and production gates.
7. Explicitly approve the account, isolation, support, privacy, recovery and release evidence before
   accepting real client data. Operate with monitored recovery and reviewed onboarding; review any
   future scaling or migration separately.
