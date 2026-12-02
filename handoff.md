# Current handoff

## Current objective

Restart the API using Express and rebuild the database code from scratch. Retain the bidder and
staff web applications for later adaptation. Preserve accepted product and safety requirements,
and develop new tests alongside the new implementation.

## Status and next action

On `restart/express-api-database`, the old API, database, test suites, database scripts, obsolete
planning files and placeholder domain package have been removed. Backend-only shared code, an unreferenced staff integration module and
unused dependencies have been removed. The application READMEs describe the current disconnected previews.
Accepted product, session and audit decisions are retained in the product spec and decision record. No new backend or database exists.

Both web applications run disconnected sample-data previews. The bidder catalogue, auction and lot
detail use sample data directly. The staff application retains its Cloudscape prototype; inactive
staff integration modules and the now-unused shared package were removed. Review the retained
interfaces and accepted product requirements when planning future implementation. Do not build an
API or database yet. Frontend builds do not establish a usable or secure auction system.

## Architecture critique interview

The user ended the interview and asked to record accepted decisions. See the
[critique interview decisions](docs/architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30),
the updated first-release spec and architecture contracts. Questions Q131 onward were not answered. The architecture overview and decision record were
reconciled for stale identity, replay, recovery and payment wording and broken references.
The critique is not fully resolved: transaction and SSE protocols, financial details, deployment,
security, operations, capacity and recovery implementation and evidence still require review. Do not
resume the interview automatically. No API or database implementation is authorized by this record.

## Cleanup review

The restart cleanup was reviewed against the accepted first-release spec and recorded decisions.
Both disconnected previews remain, including the Cloudscape staff prototype. Removed connected
staff and bidder integration code is available in Git history.
The architecture, live-update and readiness references were reconciled where
they still described removed backend components or the former migration. No API or database has been built or verified.

## Deployment direction

Initial deployments will use S3 and CloudFront for the bidder and staff frontends, and AWS EC2
for the API, PostgreSQL and required workers, through CI/CD. API requests will reach each public
EC2 instance directly without WAF; TLS termination, network controls and request limits require
design and review. The local PostgreSQL Compose scaffold and
local secret-resolver instructions were removed; no database volume was touched. The disconnected
web previews and their build tools remain. Issue #2 is complete: preview CI passed pull-request and
post-merge GitHub-hosted runs. Deployment, secret delivery and isolated synthetic
verification still need design and review; no AWS infrastructure was created. Deployed AWS
operations remain user-operated by default under AGENTS.md.

The owner confirmed that the first deployed preview tracer uses S3 and CloudFront from the outset;
see the [hosting decision](docs/architecture/decisions.md#frontend-tracer-hosting---2026-11-30)
and first-release spec version 0.4. The delivery design and dependency-aware issue breakdown still
require review before implementation or provisioning.

The owner selected AWS CDK for infrastructure as code; see the
[decision](docs/architecture/decisions.md#infrastructure-as-code---2026-11-30) and first-release
spec version 0.5. The detailed delivery design remains open for review.

Issue #3 delivery design is in progress. The owner agreed to TypeScript for CDK, confirmed a
separate non-production account, and selected the bidder preview for the tracer. On 2026-12-02,
the owner selected the CloudFront-provided hostname for that frontend and
`api.dreadlocksbycrochet.ca` for the future API server, superseding the earlier proposed frontend
hostname. Route 53 manages the existing domain; its hosted-zone account remains unknown. Evaluate
`ca-central-1` and minimize cost. The
[draft proposal](docs/architecture/frontend-delivery-proposal.md) requires further design, cost
estimation and review before implementation or provisioning.
The draft includes a candidate `ca-central-1` boundary, an incomplete cost model, browser-route and
permission concerns, and a dependency-aware breakdown. The frontend tracer no longer depends on
the existing DNS zone; verify its ownership and review API DNS, HTTPS and cross-origin access
before connecting an API. Finalize the estimate and review the delivery contract before
implementation. GitHub issue #3 could not be retrieved because GitHub API access failed;
reconcile its body once accessible. No resources were provisioned.

A [candidate transaction map](docs/architecture/bid-transaction.md#proposed-transaction-map-for-review)
has been reviewed against the current contracts. The [review findings](docs/architecture/bid-transaction.md#review-findings---2026-11-30)
identify unresolved writer coverage, concrete lock-graph proof, replay authorization and worker
progress. Next, develop and review the replay authorization and worker selection contracts, then
review the concrete schema and lock graph before prototyping. Operator workload targets and
concurrent test evidence remain open. The owner reaffirmed the [auction-row locking direction](docs/architecture/decisions.md#auction-row-locking-direction---2026-11-30);
the detailed candidate protocol is not yet approved for implementation.
