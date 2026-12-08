# AuctionPro Architecture

This overview describes the accepted deployment direction and links the product and technical
contracts. The Express API and database are being rebuilt, with some slices implemented and locally
verified. Some detailed contracts still contain historical examples and must be reconciled before
they are used to implement a feature.

## Architecture components

These sections are being populated incrementally. Existing architecture contracts remain applicable
while their content is reviewed; an empty section does not imply that no decisions exist. The bid
replay and closing-worker material below incorporates the issue #4 review.

### Frontend

### API

### Identity and authorization

### Database

#### Transaction schema, locks and privileges

The owner accepted [issue #9](https://github.com/amir-candido/auction-pro-si/issues/9) as a
completed design review with blockers. Its schema, interfaces and lock order are candidates for
review, not an approved protocol or evidence of implemented controls. Apply later accepted identity,
authorization and database decisions to the relevant slice; completing this review did not approve
dependent implementation. Reconcile schedule and access interactions before protocol approval.

The review identified these logical records and invariants for the bid and close design; they do
not prescribe a final physical schema or direct table access:

- Preserve a stable principal binding to verified provider, pool and subject; auction and lot
  identities; and registrations unique to a bidder and auction. References must preserve the
  auction and registration relationship, including a lot's membership in a group in the same auction.
- Each visible lot needs one effective deadline and extension counter, on the lot or its shared
  group as appropriate. Mode, membership and lifecycle rules need enforcement beyond composite
  foreign keys. Current registration eligibility and leading/won counts must be checked under the
  reviewed transaction protocol.
- A retained bid request is unique by bidder and request key and stores the canonical lot, maximum
  in integer CAD cents and original decision. Enforce that an incomplete claim cannot commit,
  including on privileged-function errors and direct paths. Accepted bid identity and order, price,
  leader, counts and at most one terminal outcome per lot require consistent constraints and atomic
  transitions. The exact proxy calculation and physical constraints remain to be designed.
- Audit, notification and refresh intents need stable logical effect identities at the transition
  and recipient/channel granularity where applicable. Commit required effects with the business
  change and dispatch afterward; a sequence alone proves neither semantic uniqueness nor commit
  order. Email and SSE dispatch are outside business transactions.
- A proposed server-maintained schedule revision covers inputs and edits that can change a
  regeneration result, including membership and manual edits. Under the auction lock, compare the
  preview's base revision, revalidate, apply and increment atomically. Define preview binding and
  the full invalidation set; a revision is concurrency control, not authorization.

Store deadlines and decision times as unambiguous instants with consistent database precision;
choose precision and input rounding and test equality at stored precision. Sample decision time
once after locks and fresh reads. The schedule rules above govern extension and postponement.

##### Candidate lock order and writer inventory

The review's candidate uses READ COMMITTED and fresh statements, a principal lock `P`, a bid
request-key claim `K` and an auction lock `A`. It proposed `P FOR SHARE` for protected actions,
ordered principal locks in the strongest required mode for global access changes, and
`A FOR NO KEY UPDATE`, held until transaction end. Subsequent group, lot and registration writes
follow the auction lock in that class order and ascending immutable ID order. These modes and
edges require review against actual SQL and later decisions; they are not a proven lock graph.

| Writer | Candidate ordering and boundary |
| --- | --- |
| Bid or replay | `P → K`; a new bid then takes `A`, rereads decision state and commits the decision and effects. A conflicting replay uses a fresh authorized read of the original resource without taking `A`. |
| Close worker | `A → group/lot/registration → outcome and effects`, one lot per transaction; selection is advisory and state and deadline are reread. |
| Withdrawal, postponement, schedule, publication or start change | Actor `P → A → affected group/lot and effects`; recheck current state, permissions and applicable deadline. |
| Registration, terms, proof review, limit or auction eligibility | Actor `P → A → registration and effects`; review any target-principal policy or lock dependency. Document transfer stays outside the transaction. |
| Global account change | Lock actor and target principals in immutable-ID order, strongest mode first, then change status and audit; the candidate does not take an auction lock. |
| Creation, provisioning, repair and migration | Use separately reviewed paths and inventory their writes and authority. Drain writers and check invariants when migrating decision state. |
| Financial and exceptional actions | Their contracts remain separate; any writer of bid decision state must join the reviewed graph. |

The intended edges are `P → K → A → children → effects`, `P → A → children → effects`, and
ordered principal locks followed by role or audit work; workers begin at `A`. An auction-lock
holder must not acquire a conflicting request-key or principal lock in reverse order. Inspect
foreign-key checks and referenced-key changes, unique-index conflicts, cascades, policy functions,
triggers, deferred constraints, audit and outbox effects, and error and retry paths. Compatible
key-share checks on immutable keys do not by themselves prove the complete graph.

##### Identity and effective authority

The API verifies Cognito identity and the database determines current local permissions and
ownership. Bind the verified provider, pool and subject to transaction-local context on the same
connection used for protected work. `SET LOCAL` limits context lifetime; it does not itself prove
who is allowed to assert that identity. The trusted application/database boundary, SQL-capable
role threat model, provisioning and binding recovery require explicit review. An unverified
subject must not attach to an existing principal or rebind historical identity.

Review actual login and execution roles, memberships, `PUBLIC` grants, table ownership, RLS,
function owners, search paths and nested calls together. Runtime roles must not own protected
tables or bypass RLS. A security-definer function can execute with an owner's authority; neither
the existence of a function nor FORCE RLS alone proves correct identity binding or constraints on
all privileged roles. Locking reads also have privilege and RLS implications: verify that the
actual role can perform required locks without gaining unintended writes. Closing workers need
only narrow candidate and one-lot closing interfaces, with no broad private-data access.

Set context inside each transaction and verify that connection reuse after commit, rollback,
error, timeout, cancellation or abandonment cannot expose a previous identity. Review absent or
malformed context and direct and indirect access using actual effective privileges. Global
revocation coordination and auction-specific access predicates must preserve the replay rules;
bidding ineligibility alone does not remove access to an owner's historical decision.

##### Review and verification requirements

Before approving the complete protocol or dependent implementation, review actual schema, SQL,
constraints, roles, function owners and every participating writer and implicit lock; demonstrate
that failure and retry paths do not create unsafe reverse edges. Specify complete-request
enforcement, worker snapshot materialization, preview revision binding, timestamp precision and
logical effect uniqueness. Later identity and staff decisions must be reconciled with the concrete
interfaces; do not assume the original review's open inputs remain unresolved or are automatically
satisfied.

Use synthetic data, actual runtime roles and independent PostgreSQL sessions to exercise bid and
close in both orders, extension, postponement, withdrawal, group caps and equality, competing bids
and cross-lot limits. Force global and auction-specific revocation against bid and replay, including
a bid waiting for the auction lock while suspension waits for the principal. Check request-key
conflicts, changed payloads, rollback, timeouts and unknown commits; worker overlap and restart;
stale previews; and exact state, counts, audit and intent effects. Test identity binding, RLS,
direct and indirect access, alternate search paths and context reset on reused connections.

Agree representative bid rates, closing bursts, concurrent auctions, worker cadence and concurrency,
test duration, decision and lock-wait latency and oldest-overdue ceilings with the operator. Measure
revocation latency, worker pass duration and snapshot resource use. The issue #9 review ran no
PostgreSQL, security, concurrency, worker or capacity tests and established no throughput,
starvation-free progress or latency guarantee.

### Bidding and closing

#### Staggered schedules and soft close

The owner confirmed the issue #8 schedule design review. Its rules describe agreed product
behavior, not verified implementation or release acceptance. Staff order lots and generate
staggered deadlines from a starting deadline and a positive interval. The start applies to the
first lot or shared-close group; add one elapsed interval for each subsequent lot or group.
Show each lot's deadline before publication and to bidders afterward.

In individual mode each lot has its own deadline and extension count. In shared mode each
group has one deadline and count; a qualifying extension affects all open lots in that group,
not other groups. Extensions can make groups overlap or finish in a different order. Generate
shared groups from a positive whole number of consecutive ordered lots; any remaining lots
form a smaller final group. Before bidding opens, staff may adjust individual deadlines and
group assignments, including giving different lots or groups the same deadline. A lot moved to
a group takes its deadline. Review and confirm changes before regeneration replaces existing
deadlines or assignments, including manual edits; reject a stale preview and require a new review.

Every lot deadline must be later than bidding start. Before postponing the start to or beyond a
deadline, staff must first adjust the affected schedule. A lot added after publication needs a
valid deadline and, in shared mode, exactly one group before bidders can see it. Published
pre-opening schedule edits show updated deadlines and a visible change notice to bidders and
are audited; email requirements remain for notification design.

The review records closing mode, trigger window, extension duration and optional cap as fixed
before bidding opens. The window and duration are positive, with duration at least the window;
a configured cap is a positive whole number, and an omitted cap means unlimited extensions.
For an accepted bid decided at or after the trigger-window start and before the effective
deadline, the candidate deadline is decision time plus duration. If the cap permits and the
candidate is later, advance the lot or group's deadline and increment its count once; if equal,
change neither. At the cap, valid bids before the deadline remain possible without extension.
An accepted self-raise or immediately outbid maximum can qualify; a rejected bid never extends.

After opening, staff may postpone an unexpired open lot or group with a reason, attribution and
audit; show bidders the reason and revised deadline promptly. Ordinary postponement neither
consumes nor resets the extension count. Ordinary edits cannot shorten deadlines, reopen expired
lots or move lots between shared groups. Withdrawing a lot does not change its group's deadline
or extension count. Exceptional interventions remain to be specified.

Each auction has a named time zone for entry and display; store and compare deadlines as
unambiguous instants. Staff resolve ambiguous local times before applying a schedule and choose
a valid alternative for nonexistent local times. Generated intervals use elapsed time across
clock changes. Staff may edit the auction time zone after publication; changes are attributed
and audited.

Capture bid decision time after decision locks and fresh state checks. A decision at or after
the effective deadline is rejected; a decision before it can commit later and must be observed
by closing. Workers recheck the current deadline under the relevant lock; selection is advisory.
The concrete group and deadline representation, stale-preview comparison and transaction boundary,
time precision, audit and refresh effects, privileges and complete lock graph remain for review.

Verify the implementation with synthetic data and independent PostgreSQL sessions: bid and close
in both orders around a deadline; competing bids, postponement, withdrawal and close; shared-group
counts, caps and rollback; exact deadline and trigger boundaries; stale previews, schedule edits,
time-zone transitions, lot visibility, notices and audit. The review ran no PostgreSQL, worker,
concurrency or capacity checks. Worker progress and capacity targets remain open.

#### Bid decision replay

An active bidder may read their own retained bid decision even after the auction closes or their
registration is rejected, suspended or otherwise ineligible to bid. Reading a historical decision
is distinct from placing a new bid. Account-level revocation and other applicable current access
controls still apply. The owner accepted these access decisions and the ordering of the protected
authorization decision against auction-specific revocation: a read authorized before revocation
may finish; a read whose authorization snapshot follows the committed revocation is denied.

An identical authorized retry returns the original decision without repeating effects. The request
key is scoped to the bidder within the installation, and committed decisions do not expire. A
changed lot or amount conflicts only after access to the original resource is authorized. A current
auction snapshot is separate from the original decision and requires its own authorization. A
denial must not disclose or overwrite the retained decision.

The proposed protected read authenticates the provider, pool and subject, establishes
transaction-local context and checks the active principal. Following a request-key conflict, it
uses a narrowly granted, RLS-protected database operation to authorize the original resource before
revealing whether a decision exists or comparing the canonical lot and amount. The concrete policy,
claim behavior, privileges, side channels and coordination with global revocation and the lock
graph remain to be reviewed and tested; a statement snapshot alone does not prove the protocol.

Concurrent retries should wait for the first transaction where practical, then reauthorize its
committed result; after rollback a contender may claim the key and decide afresh. A timeout, lost
connection or unknown commit acknowledgement leaves the outcome unresolved: retry or check with
the same key. A claim must not commit without its complete decision. Wait budgets and response
details remain open.

#### Closing decisions

Selection of a due lot does not reserve it or authorize closing it. The proposed worker obtains the
auction lock for each candidate in a separate short transaction, then rereads the lot and its
current individual or shared-group deadline and samples database decision time. It closes only an
open lot that is still due. A terminal, withdrawn, postponed or extended lot produces no close
effects. The terminal outcome, counts, required audit and notification intent commit together;
email is sent separately. Closing must be idempotent, including after an unknown commit outcome.

Bid and close decisions coordinate on the auction row. The detailed lock graph must include other
writers and implicit waits from policies, triggers, indexes, foreign keys, audit and notification
intent. The reviewed design must preserve fresh state checks and avoid reverse lock ordering.

### Workers

#### Closing-worker selection and retry

The issue #4 review proposed a narrowly privileged interface that selects due open lot identifiers
and necessary ordering fields by observed deadline, auction ID and lot ID. Each pass materializes
a finite advisory snapshot, processes it in bounded pages and advances past busy, failed or
no-longer-due candidates. It then starts a fresh pass; newly due lots and changed deadlines are
reconsidered later. A restart discards the transient list. No auction lock or long-lived database
transaction is held across candidates.

Workers may select the same lot. Lock waits and transaction time are bounded; a lock timeout,
deadlock or retryable abort rolls back the attempt and allows scanning to continue. An unknown
commit outcome is retried through the idempotent close interface. Persistent failures must remain
visible and retryable. Selection and closing interfaces must expose only the access needed for
their work, without broad table access or RLS bypass.

The finite snapshot is a proposal, not a proven progress or latency guarantee. Its creation and
storage costs, worker cadence and concurrency, retry budgets, workload and acceptable overdue and
lock-wait targets need design and measurement. Operators need visibility into overdue open-lot age,
failure category and last failure, with appropriate alerts; failure reporting must not claim a
close outcome or depend on a rolled-back close transaction.

#### Review and verification still needed

Issue #4 was completed as a design review, not as an implementation or test result. Review the
actual schema, ownership, RLS policies, effective grants, function ownership and complete lock graph
together. With synthetic data, actual runtime roles and independent PostgreSQL sessions, verify
replay ownership and revocation, changed and missing keys, concurrent retries and uncertain
outcomes. Verify worker contention and revisiting, duplicate workers, restarts, transaction failures,
deadline changes and bid/close ordering, including shared groups. Check that outcomes, counts, audit
and notification intent occur exactly once, and measure progress under an agreed workload. No
PostgreSQL, security, concurrency or capacity tests ran as part of the issue #4 review.

### Live updates

### Operations

## How to use this document

Start with the deployment direction and the document map below, then use the relevant detailed
section for the question at hand. This document describes requirements and proposed designs. [Release readiness](../release-readiness.md) records broader checks. `AGENTS.md` contains the applicable
review and execution constraints.

The detailed specifications still require review and reconciliation. Record conflicts and obtain the
applicable review. SQL, queries and pseudocode illustrate the accompanying rules and require the
same review as other design details.

## Status and precedence

| Material | How to use it |
| --- | --- |
| Agreed deployment direction | The single-instance direction records the user’s agreement to the high-level topology; its detailed design and production use still require review. |
| Detailed database, engine and transaction sections | Reference specifications for their named subjects; historical material is being reconciled for the fresh implementation. Other unresolved differences and detailed decisions require human review. |
| SSE live-update direction | SSE hints, HTTP snapshots and ordered delivery checkpoints are agreed directions. On lost freshness, show stale information and disable bidding until recovered; two-second checkpoints, two-second commit-to-display and eight-second expiry are initial test targets. The detailed protocol, final bounds, implementation and verification require review. |
| SQL, queries, pseudocode and examples | Illustrations of the accompanying design, subject to correctness, implementation and deployment review. |
| Feature artifacts and linked evidence | Source for active task order and observed verification; release readiness is recorded separately. |

The document map identifies the reference section for each subject. The agreed deployment direction
supersedes the former ADR-001 topology only as described in that direction; other safeguards remain.
`AGENTS.md` supplies the project’s execution and review constraints. When requirements or detailed
sections conflict, preserve the conflict, obtain the applicable human review and record the decision
before changing the affected behavior.

### Reading the bid and close contracts

Start with the [bid transaction flow](bid-transaction.md) for the bid decision and
the [close-worker operating model](lot-closing.md) for closing. These are the current
contract locations for their respective boundaries. The [engine rules](auction-rules.md)
describe product behavior; the [database design](database-and-rls.md)
describes proposed data and isolation boundaries. Related sections must be reconciled with those
contracts rather than treated as independent approval of a conflicting recipe.

Use these distinctions at the point where a rule or example appears:

- **Agreed decision:** only the specifically identified product rule or operating decision is
  agreed. Its detailed design, implementation and verification can still be open.
- **Proposed detail:** a candidate design requiring the applicable review before implementation;
  approval remains open.
- **Unresolved question:** a decision or conflict that requires review. Do not fill the gap by
  assuming an example or existing code is correct.
- **Historical example:** retained context with its specific conflict and replacement or open
  question identified; use it for context during review.

Known incorrect recipes must be removed from the active specification or explicitly identified as
historical at their point of use. A retained example must state its particular limitation; a general
disclaimer alone is insufficient. Where a safe replacement depends on an unresolved design, describe
the contract and link the review question rather than inventing executable SQL. Reconciliation is in
progress, so older examples elsewhere may not yet follow these conventions.

Feature artifacts and evidence distinguish implementation and verification from release acceptance.

### Known unresolved specification questions

- **Bid decision time implementation:** The user agreed to the decision-time rule in the bid
  transaction section. PostgreSQL `now()` is transaction-start time and cannot implement that
  rule. Locking, applicable deadlines, implementation and verification still require review.
- **Close-worker implementation details:** The agreed [closing contract](lot-closing.md) describes the operating model. Its narrow
  selection interface and permissions, end-to-end lock order, deadline handling and implementation
  details still require review and verification. The former batch recipes did not establish
  separate commits and have been removed.
- **Live-update freshness:** An open SSE connection or heartbeat does not prove event delivery.
  The agreed checkpoint direction needs a reviewed protocol, bounded delivery and verification.
- **Idempotent bid responses:** The product owner approved separately presenting the original bid
  decision and a current authoritative snapshot, treating uncertain outcomes as unknown and safely
  retrying the same request. Permanent retention of committed request identities and results is agreed. The [recorded decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30) specify initial response fields and concurrent retry behavior; their detailed protocol and implementation require review.
- **Auction status and soft close implementation:** The product decisions below are agreed; review
  concurrent state changes, extension configuration and implementation against them. Review illustrative designs against the reviewed rules.
- **Registration state:** The former bid skeleton used registration state read before locking to
  evaluate limits. It was removed; the current limit and count must be read under the reviewed
  locking protocol.
- **System errors:** A rolled-back transaction cannot retain its own `SYSTEM_ERROR` attempt.
  Report failures separately, without claiming an unknown outcome failed or recording a false
  business rejection; the operational reporting and any separate persistence path require review.
- **Operational examples:** Older worker reporting references must be reconciled with the agreed
  host-based deployment direction and its unresolved monitoring design.

This list records known questions; a complete audit and applicable approvals remain open.

## Contents and document map

| Section | Purpose | Status and review boundary |
| --- | --- | --- |
| [Single-instance deployment direction](#architecture-single-instance-client-deployment-direction) | Client topology, operations, recovery and release gates. | High-level direction agreed; infrastructure, security and operational details need review. |
| [Code architecture](code-architecture.md) | Capability-oriented API and frontend organization and responsibilities. | Agreed direction; feature contracts and verification remain applicable. |
| [SSE live-update design](live-updates.md#architecture-sse-live-update-design-for-review) | Proposed refresh hints, snapshots and failure recovery. | Proposed for review; implementation and verification remain open. |
| [Database schema and RLS](database-and-rls.md) | Intended schema, isolation and worker boundaries. | Proposed detailed design; governs schema and isolation subject to reconciliation and review. |
| [Native auction engine rules](auction-rules.md) | Intended product behavior and auction rules. | Intended product-rule authority; detailed rules have not been newly reviewed or reconciled. |
| [Bid placement transaction](bid-transaction.md) | Bid decision, locking, idempotency and side effects. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |
| [Lot closing transaction](lot-closing.md) | Close-worker and final outcome behavior. | Proposed transaction design; intended implementation authority subject to reconciliation and review. |

The map describes intended authority by subject. Applicable reviews remain required for high-risk
changes. Known review questions include bid decision implementation, batch and lock scope,
live-update delivery health and the meaning of stored idempotent responses.

## Architecture: single-instance client deployment direction

Status: architecture direction agreed by the user, 2026-11-14; frontend hosting and API entry
point revised 2026-11-30. Detailed infrastructure, security
and operational reviews remain required before implementation and deployment. The former integration
proposal remains separate from this design.

### Decision and historical context

AuctionPro is an auction web app with a provider-operated installation and separate PostgreSQL
database per client. Each installation serves one auction business.
This replaces the former ADR-001 deployment topology (CloudFront/S3, API Gateway, Lambda, RDS,
RDS Proxy and EventBridge scheduling) for these installations only, including its prohibition on
separate client databases. Product, authentication, transaction, audit, privacy, observability and
scope requirements remain applicable subject to the ongoing design reconciliation. A deployment plan for this
repository still requires approval. The direct API entry point and its security controls require
detailed infrastructure and security review.

### Product and ownership

AuctionPro is operated by its provider for each client, with a separate EC2 instance and database
per client in the provider's AWS account. AWS Marketplace distribution and customer-operated AMIs
are not part of this direction. The client uses the application for its own staff, bidders,
auctions and lots. Provider access to customer data must be authorized, limited and auditable.

Each client will have its own domain or subdomain, including both provider-controlled subdomains
and client-owned domains. The exact domain onboarding, DNS, certificate and trusted-host
arrangements remain open for review. The provider will personally provide support. Clients should
be able to export their data, but the export design and subsequent retention are deferred.

Staff authorization, bidder ownership, privacy, audit, worker privileges and transaction
boundaries require design and verification. Isolation between clients must be enforced through
separately scoped infrastructure, credentials, access and storage; a separate EC2 instance alone
is not a complete isolation boundary.

### Production account and client resource isolation

On 2026-11-26 the product owner confirmed a shared provider-managed production AWS account
with dedicated client resources. Each client has a separate server, PostgreSQL database and
encrypted database storage; separate staff and bidder identity pools; private document storage;
a separately scoped encrypted backup location; and installation-specific credentials and
permissions. These are target boundaries, not evidence that they are implemented or secure.

Restrict each installation to its own resources, including backups and identity services, and
verify cross-client access is denied. Limit and audit individual provider access; use multifactor
authentication for administrators. Use a separate non-production account and synthetic data by
default. Review backup access independently from application access and test each client's restore.
Shared account administration and other shared services remain potential common points of failure
and require security and operational review. Production region, detailed resource and IAM design,
provider access policy and recovery arrangements remain open for review and approval before
real client data. The choice of account layout does not itself authorize deployment.

### Domains, network and deployment security direction

On 2026-11-26 the product owner accepted the following first-release direction. This is not
evidence of implementation, verification or approval of a detailed deployment design.

- Offer each client a provider-controlled address and support a verified client-owned domain.
  Agree responsibility for domain management and renewal during onboarding.
- Require HTTPS, automatic certificate renewal and renewal-failure alerts. Accept only explicitly
  configured hosts and trusted forwarding information; restrict browser origins and authentication
  callbacks to those required by the installation, and test rejection of invalid inputs.
- Keep the database and internal application services inaccessible from the internet. Use named
  administrator access with multifactor authentication and AWS Systems Manager without a public
  administrative login port, subject to detailed access and audit review.
- The product owner decided on 2026-11-30 that API requests will reach each installation's public
  EC2 instance directly, without WAF. Review request size limits, timeouts and rate limits, monitor
  abusive traffic and failures, and provide a process to resolve false blocks promptly. Test sign-in,
  bidding and live updates; rate limits do not replace authentication or authorization.
- Deploy known, tested versions and record the version per client. Before database changes, check
  backups and recovery readiness and have a tested rollback or forward-fix plan. Schedule disruptive
  updates outside auctions unless an urgent security fix requires otherwise; alert on update and
  certificate renewal failures.

The proxy and network details, deployment and operational security review, and capacity
remain open. No deployed AWS action or production use is authorized by this direction.

### Proposed application boundaries

Each installation has its own configuration for branding, trusted hosts and operational settings.
Trusted-host validation remains a security requirement, but the host does not select an auction
business. Staff authenticate as individual users; all active staff have staff privileges. Bidder identity resolves to that bidder's profile and registrations. Every
private registration or proof operation must verify ownership or active staff status for
that operation. Public catalogue access exposes only public auction and lot data.

The host design must define the trusted proxy boundary, permitted hostnames and normalization,
forwarded-header handling, and rejection of missing or unrecognized hosts. Test direct and proxied
requests, spoofed headers and local overrides in each applicable environment. The removed host resolver and its local/dev override are historical, not evidence of production host trust.

PostgreSQL remains authoritative for auction state and audit. Application, migration and worker
roles remain separate; workers receive only the access necessary for their functions. Bid placement
and closing remain transactional database operations with their existing concurrency, idempotency,
deadline and audit guarantees. The data model does not by itself decide whether a
particular table needs another database policy; review the data and access path before changing its
protection. The deployment process must support building a database from scratch. No existing database
is authorized for deletion by this direction.

This is a target for review; the rebuilt backend does not yet exist. Detailed
identity, sessions, authorization, schema, migration, proof access, worker privileges and transaction
designs must be reconciled before protected behavior changes.

### Deployment topology

Initial deployments target AWS EC2 through CI/CD. The pipeline and deployment mechanism require
design and review; this direction does not authorize deployment.

Define infrastructure using reviewed, version-controlled AWS CDK code. The CDK implementation,
bootstrap resources and permissions, stack boundaries and pipeline integration require design and
review before provisioning.

Serve the separate staff and bidder frontend builds from S3 through CloudFront over HTTPS using
explicitly configured domains. Keep the S3 origins private and restrict access to CloudFront.
Use S3 and CloudFront from the first deployed preview tracer. Review the distribution, bucket,
domain and deployment arrangements for installation isolation.

Each installation has one EC2 instance with a public IP, receiving API requests directly over HTTPS,
and running Docker containers for the Node HTTP API, PostgreSQL, and close and email workers.
CloudFront serves the frontends and does not filter direct API traffic. WAF is not part of this
direction; the instance must handle unwanted traffic. Design and review TLS termination, the proxy,
security groups and request controls; expose only required web ports and keep internal services
private. A single instance is a point of failure; review capacity and recovery before release.
Persist PostgreSQL on a dedicated encrypted EBS volume, separate from container filesystems;
the database is not internet-accessible. Restrict administrative access and use Systems Manager
or another reviewed path. The instance has outbound access to only the services it needs.
Configure frontend asset caching and deployments to support compatible releases. Do not cache
authenticated API responses or SSE streams; review routing, authorization headers, timeouts and
reconnection, and verify live-update freshness through the deployed path.

**Browser sessions (product direction accepted 2026-11-25):** Use separate staff and bidder
Cognito sign-in with authorization code and PKCE, and keep browser credentials in tab memory only.
Use a five-minute access-token lifetime, a 15-minute ID-token lifetime and an eight-hour refresh lifetime with rotation. Reloading or
closing a tab clears its credentials; provider sign-in may ease reauthentication. Protected actions
require current application authorization. Cognito-only revocation may not be visible to offline
token checks until the access token expires. Sign-out clears the tab and attempts provider revocation;
do not claim remote revocation succeeded if it failed. These choices are not yet implemented or
verified; review security and exercise the actual Cognito and browser flows before release. The [recorded access and session decisions](decisions.md#access-sessions-and-audit) describe the
agreed behavior; the detailed implementation and deployment dependencies remain open.

Continue using Cognito for staff and bidder identity, private S3 for proof documents, and SES for
outbox email, subject to a reviewed per-client resource and IAM design. A separate private S3
backup location stores database backups and WAL. The per-client staff and bidder identity pools are already decided. Review the allocation of DNS,
email and other resources, and independently enforce access, lifecycle and quotas. Do not use shared
buckets merely for convenience without a reviewed isolation and recovery model. Review instance profile and container access to instance metadata:
an instance role is not a per-container security boundary. Supply credentials securely and never
embed them in images, logs, repositories or public configuration.

The proposed network does not assume a NAT gateway, interface endpoints, RDS Proxy or API Gateway.
Verify outbound service access, DNS, trusted hosts, TLS, Cognito callbacks, CORS, S3 presigning
and SES for the actual design. SSE is the selected live-update transport, with HTTP snapshots on
initial load, hints, reconnect and explicit recovery; periodic client polling and WebSockets are not
part of the target design. Scheduled server-side workers remain necessary. Review and verify authorization, disconnect behavior, delivery health and
bounded handling of undelivered events before relying on SSE. PostgreSQL remains the source of truth.

### Correctness and worker operation

The HTTP server must implement reviewed request authentication and authorization. Preserve the
requirements for bid idempotency and locking, effective-close enforcement, close transactions,
RLS context, audit and transactional email intent. App, migrator and worker roles remain distinct; app and
worker roles must not own tables or bypass RLS. Never expose PostgreSQL publicly or place bid/close
decisions in the proxy, scheduler or application handler.

Design worker scheduling for the new system. Preserve the close worker's specified one-minute
cadence unless separately reviewed; define single-run/overlap behavior, startup and shutdown, retries, bounded work, restart behavior,
monitoring and role-specific credentials.
An unavailable close worker must not allow late bids, and overdue open lots must be visible as
finalizing. Email failure must leave committed auction state intact and produce a visible backlog.
Invoicing, payment collection, seller settlement and staggered scheduling are required for the first
release, but remain to be specified, implemented as needed, verified and accepted. The business collects payments externally and staff record them; the particular external payment
methods and detailed workflow remain open. Automatic payment capture remains excluded unless
separately approved. Keep a reviewed list of integrations and their fallback behavior; investigate the
historical SES 403 and verify email delivery in the new system.

### First-release scope and sequencing

On 2026-11-26 the product owner decided that invoicing, payment collection, seller settlement
and staggered scheduling are required in the first release. This is a scope decision, not approval
of a detailed design, evidence of implementation, or release acceptance. Payments are collected externally and recorded by staff; the detailed workflow remains open. Automatic payment capture remains excluded pending a separate decision.

Specify and review invoice calculations and corrections, externally collected payment handling and
reconciliation, and seller settlement and adjustments. Plan staggered scheduling early enough to
inform the bid/close protocol and capacity review. Both selected soft-close modes remain required.
First-client acceptance must cover these workflows and their operating, security, audit, failure
and recovery arrangements.

### Recovery and operations

Use encrypted, PostgreSQL-aware base backups and continuous WAL archiving to a private off-instance
location, with retention and access controls per client. Define and monitor archive freshness,
backup success, disk usage and restore readiness; never treat a container restart or an unverified
live EBS snapshot as a database backup. Rehearse a complete restore on a replacement instance,
including roles, RLS, audit and bid/close checks, before any real auction. A base backup plus WAL
requires an unbroken archive; test the entire recovery chain.

**Recovery and support direction accepted 2026-11-26:** Maintain encrypted, client-specific
off-instance backups, monitor backup and archive health, and rehearse a full restore before the
first real auction and regularly thereafter. Cover uploaded documents and the information needed
for invoicing, payment collection and seller settlement as well as auction data. Start planning for
30 days of verified recovery history; separately decide any longer legal, contractual or business
retention. A backup is not an archive. Confirm feasibility and cost before making a client commitment.

Name an incident owner and backup contact. The provider leads technical recovery and communicates
known facts and uncertainties to the client. State actual support availability and the procedure
when the operator is unavailable; do not promise round-the-clock support without the capacity to
provide it. When an interruption makes auction correctness uncertain, stop accepting bids or keep
the affected auction suspended. The client's authorized auctioneer decides whether to extend,
resume, reschedule or cancel under agreed auction terms; the provider carries out safe technical
steps. Before resumption, reconcile restored bids and outcomes against available evidence and review
notifications, invoices, payments and settlements for missing or duplicated external actions.
Record discrepancies and obtain appropriate client approval.

Include ordinary backup, monitoring and routine recovery in the service price. Agree in advance
how exceptional recovery and unusually large storage costs are charged. Final support hours,
responsibilities, retention, costs and recovery commitments require a client agreement before real
auctions; acceptance of this direction does not establish an implemented or tested service.

The owner accepted initial design targets of at most 15 minutes of committed data loss and four
hours from incident detection to technical restoration. These are targets to design and test, not
measured guarantees or client commitments. Client review and authorization of auction resumption
are separate. Rehearse full restore at least annually and after material backup or recovery changes;
the complete procedure, feasibility, cost and support commitments remain open. An instance, AZ or
volume failure can interrupt auctions and lose bids after the last recoverable WAL; no automatic
failover is assumed. Reconcile bids, outcomes and notifications before resumption. See the
[recorded critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30).

Monitor externally reachable application health, PostgreSQL, close/email worker execution,
finalizing lots, email backlog, disk, memory, CPU credits, backups, WAL age and certificate expiry.
Alerts must reach a named operator, and alert delivery must be tested. Define patching, image
pinning, application release, database migration, rollback/forward-fix, access review and tested
recovery runbooks. Use least privilege and avoid logging secrets, tokens, proof contents or
private document URLs. Assess security of the host, containers and supported administrative path.

### Capacity

Select instance size only after representative concurrent bidding, live updates, staggered closing
and backup load tests. Define realistic auction load and an operating envelope before release; do
not advertise capacity before measurement. Monitor resource pressure and plan increases as needed.

### Release gates

Before any client or real data: approve architecture and account/region, isolation, domains,
credentials, recovery targets and support ownership; review infrastructure, auth, role and worker
designs; complete authorization-sensitive and auction-critical tests; demonstrate clean installation,
backup/restore and upgrade; verify staff and bidder journeys and SES delivery; and load-test the chosen
size. All AWS commands remain user-operated unless explicitly authorized under AGENTS.md.

### Decisions still needed

Production region, domain onboarding, sender identity, detailed network and resource isolation,
recovery target feasibility, verification and client commitments, support availability, capacity,
monitoring, credential delivery, worker scheduling, deployment and SSE failure behavior require review. The account and separate client resources and
identity pools are already decided above. Inventory actual runtime dependencies for the new system
before deployment. The removed migrations, roles, workers and tests are historical, not a working
migration path or evidence of the new system's safeguards.

### Implementation planning

Consult [release readiness](../release-readiness.md) for broader release checks. Obtain the applicable implementation and deployment approvals,
and use synthetic data until the release gates are met.
