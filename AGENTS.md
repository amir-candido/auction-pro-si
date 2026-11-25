# AGENTS.md
## AI Coding Rules for AuctionPro

This file contains durable AI coding rules for AuctionPro. It is intentionally not the source of
truth for current delivery status, completed prompts, deployed resources, or the next task.

Before work, read `roadmap/roadmap.md`. It is the single ordered plan for milestones, tasks, current work, and known gaps. Read supporting specifications and evidence selectively when relevant.

The approved target removes the tenant model. Tenant-specific requirements and examples in the
detailed specifications describe the legacy implementation until reconciled; they do not override
the target direction. Existing controls must remain effective until replacements have been
examined against the required safeguards, implemented and tested. Unless a stop condition applies,
the agent may perform that review and make bounded design decisions autonomously. Other auction correctness, privacy, audit and transaction requirements continue to apply.

Read large canonical documents surgically: search for relevant sections and avoid broad dumps unless the task requires them. Review-only work should be especially conservative with context.

Use one primary mode for each task: **Understand** (inspect and explain), **Build** (add a bounded capability), **Improve** (preserve behavior while improving structure), or **Sweep** (resolve a defined group of gaps). State the outcome, limits and checks in the roadmap for current work. Necessary small fixes may accompany the task; record unrelated work for later. Demonstrate user-visible behavior where possible and distinguish implemented, verified and accepted work. Keep the roadmap concise; link durable evidence rather than duplicating it. Do not create separate task or workflow documents by default.

**Project:** AuctionPro
**Purpose:** Instructions for AI coding agents working in this repository  
**Delivery model:** Vertical-slice development  
**Status:** Draft baseline rules  

---

# 1. Role of AI Coding Agents

AI coding agents may help implement AuctionPro, but they must work within the project’s product, architecture, database, security, and delivery constraints.

AuctionPro is a web application for timed online auctions. Each client has a separate
provider-operated installation and database. The target has no tenant model; the existing
implementation retains tenant controls during the reviewed transition in the roadmap. AuctionPro
prioritizes:

- auction correctness;
- client data protection and authorization;
- bidder readiness;
- proof/deposit review;
- winning-lot limits;
- transactionally safe bidding;
- lot closing;
- auditability;
- visible operational failures;
- small-team operability;
- disciplined product scope control.

AI agents must not treat AuctionPro as a generic CRUD web app.

The central product question is:

> Can this bidder safely and correctly participate in this auction right now?

All implementation work must preserve that principle.

---

# 2. Golden Rules

These rules apply to every AI-generated change.

1. **Work one vertical slice at a time.**
2. **Do not move beyond the requested task without explicit instruction.**
3. **Do not change architecture decisions without approval.**
4. **Do not bypass PostgreSQL Row-Level Security.**
5. **Do not trust client-supplied identity or authorization claims.**
6. **Do not add out-of-scope features.**
7. **Do not move bid-engine rules into API handlers.**
8. **Do not send email inside bid or close transactions.**
9. **Do not log proof-of-payment contents or sensitive payment evidence.**
10. **Do not create broad system-worker permissions.**
11. **Do not weaken auditability.**
12. **Do not invent tables or concepts that contradict the canonical specification.**
13. **Add or update tests for every authorization-sensitive or auction-critical change.**
14. **Stop and ask for review when an explicit stop condition applies.**
15. **Deployed AWS verification is user-operated by default.**

---

# 3. Current Delivery Focus

Unless explicitly instructed otherwise, assume the project is being built in vertical-slice order.

Read `roadmap/roadmap.md` at the start of a coding session and follow its current task.

Do not jump ahead to staff login, bidder login, auctions, lots, bidding, proof upload, lot closing,
dashboards, email, or exports until the required earlier slices exist or the user explicitly asks.

---

# 4. Vertical Slice Rule

Deliver one bounded, real product capability at a time across the applicable frontend, API, authorization, database, audit, operations and tests. Do not treat one technical layer as a completed slice.

---

# 5. Product Scope Boundaries

Do not add the following during the current delivery phase unless the product specification is deliberately updated:

- WebSockets and periodic client polling for live auction updates. Use SSE refresh hints and authoritative
  HTTP snapshots; preserve PostgreSQL as the source of truth. This does not authorize chat,
  messaging, mobile push, live watcher counts, or authoritative push state. Scheduled server-side workers remain necessary;
- Redis/ElastiCache as the source of auction truth;
- OpenSearch;
- ECS/Fargate;
- Kubernetes/EKS;
- shared multi-client installations or other deployment models beyond the approved single-client
  installations in `docs/Architecture.md` without review;
- live webcast auctions;
- floor bidding;
- hybrid auctions;
- sealed bids;
- buy-now;
- make-offer;
- automatic payment capture;
- automatic deposit verification;
- reserve-price enforcement;
- SMS notifications;
- WhatsApp notifications;
- accounting integrations;
- shipping automation;
- consignor portals;
- seller settlement workflows;
- public third-party API;
- AI catalogue generation;
- customer-facing AI assistant;
- internal Copilot/support assistant.

If a requested implementation appears to require one of these, stop and ask for clarification.

---

# 6. Architecture Rules

## 6.1 Canonical product architecture

The current client deployment direction is documented in
`docs/Architecture.md`. Product and transaction
requirements remain in the canonical specifications referenced below. Do not replace
approved architecture choices without explicit approval.

## 6.2 PostgreSQL is the source of truth

PostgreSQL owns durable auction state, including:

- auctions;
- lots;
- accepted bids;
- retained rejected bid attempts;
- current bid/current leader;
- auction registration state;
- proof/deposit review state;
- winning-lot counts;
- final lot outcomes;
- audit events;
- email outbox rows;
- exports.

Do not make API or worker process memory, frontend state, HTTP responses, Redis, SSE events, WebSockets, logs, or external services the source of truth.

---

# 7. Repository Structure Rules

Use the approved repository structure unless the user approves a change.

Recommended structure:

```text
auctionpro/
  apps/
    api/
      src/
      tests/
    staff-web/
      src/
      tests/
    bidder-web/
      src/
      tests/

  packages/
    db/
      migrations/
      seeds/
      tests/
    shared/
      src/
    domain/
      src/

  infra/
    cdk/
      bin/
      lib/
      test/

  docs/
    architecture/
    product/
    database/
    transactions/
    roadmap/
    runbooks/
    decisions/

  scripts/

  README.md
  AGENTS.md
  package.json
```

Do not scatter source files randomly.

When creating files, place them in the appropriate app/package/infra/docs area.

---

# 8. Installation and data protection rules

Each installation serves one client; the target has no tenant model. Keep client infrastructure,
credentials, access and storage appropriately separated. Validate trusted hosts without using the
host to select a business. Authenticate each user and authorize every private operation against
active staff permissions or bidder ownership as appropriate. Never trust client-supplied identity
or authorization claims.

The existing application still relies on tenant context and database policies. Do not bypass or
remove those controls until their replacements are reviewed, implemented and tested. Review any
resource-level database policies and preserve narrow worker privileges. Where transaction context
is required, use `SET LOCAL` so pooled connections cannot retain it after the transaction.

---

# 9. Authentication and Authorization Rules

Cognito proves identity only.

Cognito does not prove:

- installation access;
- staff role;
- bidder auction registration;
- deposit approval;
- proof status;
- bidding eligibility;
- support access.

Authorization must be resolved through PostgreSQL records.

## 9.1 Cognito pools

Use two Cognito User Pools:

```text
BidderUserPool
StaffUserPool
```

Do not assume `cognito_sub` is globally unique by itself.

Use a uniqueness boundary like:

```text
provider + cognito_user_pool_id + cognito_sub
```

## 9.2 Staff authorization

Staff actions require:

```text
authenticated staff identity
active user
active installation-wide staff access
required role/permission
```

## 9.3 Bidder authorization

Bidder actions require:

```text
authenticated bidder identity
active user
bidder profile owned by the authenticated user
auction-specific registration
registration/readiness/deposit/proof/limit checks where relevant
```

A bidder profile alone does not grant permission to bid.

---

# 10. Database and Migration Rules

## 10.1 Runtime roles

Runtime application roles must not:

- own protected application tables;
- bypass RLS;
- use table-owner privileges;
- have broad direct access to worker-only functions.

Use separate database roles:

```text
auctionpro_migrator
auctionpro_app
auctionpro_worker
auctionpro_readonly optional
```

## 10.2 Migrations

All schema changes must be migrations.

Migrations must be reviewed carefully when they affect:

- RLS policies;
- protected application tables;
- bid placement;
- lot closing;
- idempotency;
- winning-lot counts;
- proof documents;
- audit events;
- worker permissions.

## 10.3 Referential integrity

Use explicit primary, unique and foreign keys to enforce resource relationships and ownership.
Review changes to existing keys together with authorization and transaction boundaries.

## 10.4 Naming clarity

Do not use ambiguous names.

Use explicit names:

```text
user_id
bidder_profile_id
auction_registration_id
staff_membership_id
current_leading_auction_registration_id
```

Do not use `bidder_id` to sometimes mean user, profile, and registration.

---

# 11. Bid Engine Rules

> **Canonical spec:** `docs/architecture/bid-transaction.md#auctionpro-place_bid-transaction-specification`.
> If this digest and the spec disagree, the spec wins; fix the digest.

Bid placement is the most important correctness boundary in AuctionPro.

## 11.1 Canonical bid path

Bid placement must go through:

```text
POST /auctions/{auctionId}/lots/{lotId}/bids
```

The API handler may:

- authenticate;
- authorize;
- validate request shape;
- assign request ID;
- open database transaction;
- set any required transaction-local authorization context;
- call `place_bid(...)`;
- commit or roll back;
- return response JSON.

The API handler must not:

- manually implement bid rules with many separate SQL calls;
- update lot current bid directly;
- update current leader directly;
- update winning-lot counts directly;
- apply soft close directly;
- send email directly;
- call external systems inside the bid transaction.

## 11.2 Database function owns bid decision

The database function `place_bid(...)` owns:

- lot locking;
- bidder registration resolution;
- idempotency;
- auction validation;
- lot validation;
- close-time validation;
- bidder eligibility validation;
- proof/deposit validation;
- winning-lot limit validation;
- amount validation;
- accepted bid insert;
- rejected bid attempt insert where retained;
- current lot state update;
- winning-lot count update;
- readiness recalculation;
- soft-close extension;
- audit events;
- email outbox row creation where required;
- deterministic response generation.

## 11.3 Idempotency

Every bid request must include an idempotency key.

Target idempotency boundary after the reviewed tenant removal:

```text
auction_id + lot_id + auction_registration_id + idempotency_key
```

Duplicate request must not:

- insert another accepted bid;
- change lot state;
- increment bid count;
- change winning-lot counts;
- extend soft close again;
- queue duplicate critical notifications.

## 11.4 Concurrency

The bid engine must prevent:

- two current leaders for one lot;
- duplicate accepted bids for one idempotency key;
- same bidder exceeding winning-lot limit through concurrent bids;
- partial accepted state after rollback.

Use:

- lot row lock for same-lot bidding;
- transaction-scoped advisory lock for same auction registration across lots;
- deterministic affected-registration row locking.

---

# 12. Lot Closing Rules

> **Canonical spec:** `docs/architecture/lot-closing.md#auctionpro-lot-closing-transaction-specification`.
> If this digest and the spec disagree, the spec wins; fix the digest.

Lot closing is the second major correctness boundary after bid placement.

## 12.1 Close worker responsibility

The close worker persists final outcomes.

It does not decide whether late bids are valid.

Bid-time close enforcement belongs to `place_bid(...)`.

If server time is at or after `effective_close_at`, the bid must be rejected as:

```text
LOT_CLOSED
```

even if the close worker has not yet persisted `sold` or `passed`.

## 12.2 Finalizing

`finalizing` is a derived display/read state.

Do not store `finalizing` in `lots.status`.

Derived finalizing condition:

```text
lots.status = open
and server_now >= lots.effective_close_at
```

During finalizing:

- bid button disabled;
- bid API rejects as `LOT_CLOSED`;
- SSE updates and snapshot recovery continue; show a stale state if recovery fails;
- staff dashboard shows finalizing;
- close worker eventually persists sold/passed/withdrawn.

## 12.3 Worker permissions

Workers must not receive broad application table access.

Use narrow approved functions such as:

```text
close_due_lots(...)
close_lot(...)
claim_email_outbox_batch(...)
```

If implementing `SECURITY DEFINER` functions:

- owner must be no-login;
- function must be narrow;
- search path must be safe;
- function must not expose arbitrary private rows;
- request API roles must not execute worker-only functions.

---

# 13. Email Outbox Rules

> **Canonical details:** `docs/architecture/bid-transaction.md#auctionpro-place_bid-transaction-specification`
> (email outbox rows created by bid transaction) and
> `docs/architecture/lot-closing.md#auctionpro-lot-closing-transaction-specification` (email outbox
> rows created by close transaction). If this digest and the specs disagree, the
> specs win; fix the digest.

Do not send email directly inside:

- bid transaction;
- close transaction;
- withdrawal transaction;
- proof review transaction.

Business transactions insert durable rows into:

```text
email_outbox
```

A scheduled worker sends and retries.

Email failure must not:

- roll back accepted bid;
- change current leader;
- change lot outcome;
- change winner;
- corrupt auction state.

Use deterministic dedupe keys for critical notifications.

---

# 14. Audit Rules

> **Canonical details:** `docs/architecture/database-and-rls.md#auctionpro-database-schema-and-rls-design` (audit_events
> table schema) and `docs/architecture/auction-rules.md#auctionpro-native-auction-engine-rules` (which actions
> must be audited). If this digest and the specs disagree, the specs win; fix the
> digest.

Audit events are product data.

CloudWatch logs are not a substitute for audit history.

Important actions must write audit events, including:

- installation configuration changes where consequential;
- staff invitation/role change/removal;
- auction creation/publication/status change;
- lot creation/edit/publication/withdrawal;
- bidder registration;
- terms acceptance;
- proof upload;
- proof staff view where required;
- proof review;
- deposit verification;
- bidder approval/rejection/block/unblock;
- winning-lot limit change;
- bid accepted;
- retained bid rejection;
- bidder outbid;
- soft-close extension;
- lot sold;
- lot passed;
- email queued/sent/failed;
- export generated;
- support/operator access.

Audit records should include:

```text
auction_id where applicable
lot_id where applicable
bidder_profile_id where applicable
auction_registration_id where applicable
actor_type
actor_user_id where applicable
action
before_state where useful
after_state where useful
reason
metadata
request_id
created_at
```

---

# 15. Proof Document and Privacy Rules

> **Canonical details:** `docs/architecture/database-and-rls.md#auctionpro-database-schema-and-rls-design`
> (proof_uploads and deposit_reviews schema). If this digest and the spec disagree,
> the spec wins; fix the digest.

Proof-of-payment documents may contain sensitive payment evidence.

Never log:

- proof document contents;
- raw extracted text;
- raw private document URLs;
- sensitive payment evidence;
- full JWTs;
- secrets;
- access keys.

Private proof documents must use:

- private S3 bucket;
- S3 Block Public Access;
- server-side encryption;
- presigned upload URLs;
- presigned staff-view URLs;
- file size limits;
- allowed MIME types;
- installation-scoped storage and auction/registration key prefixing;
- metadata stored in Postgres;
- audit events where required.

Bidders must not read other bidders’ proof documents.

Staff must have the required permission to view proof documents. Separate installations must not
have access to one another's proof documents.

---

# 16. Testing Rules

AI-generated code must include or update tests when changing meaningful behavior.

## 16.1 Required test categories

Use the applicable categories:

- unit tests;
- API integration tests;
- database/RLS tests;
- transaction tests;
- concurrency tests;
- worker tests;
- end-to-end tests;
- security/authorization tests.

## 16.2 Critical test areas

Maintain tests proving:

- client installation resources are appropriately isolated;
- absent or invalid authorization fails safely;
- any transaction-local context resets;
- inactive or insufficiently privileged staff are denied;
- bidder cannot access another bidder registration;
- bidder cannot upload/read proof for another registration;
- valid bid is accepted;
- bid below next required amount is rejected;
- duplicate idempotency key does not create duplicate bid;
- same idempotency key with different amount is rejected;
- two bidders cannot both become current leader;
- same bidder cannot exceed limit through concurrent bids;
- bid after effective close time is rejected;
- accepted bid inside soft-close window extends close;
- rejected bid does not extend close;
- due lot with bid becomes sold;
- due lot without bid becomes passed;
- close worker retries safely;
- stuck finalizing lot is visible;
- email failure does not change auction outcome;
- proof document access respects ownership and staff permissions.

---

# 17. Observability Rules

Use structured logs.

Recommended fields:

```text
request_id
process_invocation_id
environment
auction_id where relevant
lot_id where relevant
user_id where safe
actor_type
action
result
latency_ms
error_code
```

Do not log sensitive content.

Add metrics/alarms for critical operational paths, including:

- bid API 5xx;
- bid API p95 latency;
- bid rejection spikes;
- HTTP API 4xx/5xx spikes and request failures;
- API and worker process failures, timeouts, and restarts;
- PostgreSQL CPU/storage/connections and connection-pool pressure;
- close worker failures;
- lots stuck finalizing;
- email worker failures;
- email retry backlog;
- proof upload failures;
- WAF block spikes;
- AWS budget threshold.

---

# 18. AI Task Execution Protocol

When given a task, follow this process.

## 18.1 Before coding

Identify:

```text
Which vertical slice does this support?
Which files should change?
Which database tables/functions are affected?
Which authorization, data-protection and RLS rules apply?
Which tests are required?
Which stop conditions could be triggered?
```

If the task is ambiguous, ask for clarification before coding.

## 18.2 During coding

- Keep the change narrow.
- Do not modify unrelated files.
- Follow existing patterns.
- Use explicit names.
- Preserve architecture boundaries.
- Add tests alongside implementation.
- Update docs when behavior or commands change.

Use judgment about edge cases: weigh a scenario's likelihood, practical impact and existing safeguards against the time needed to address it. Do not expand the task or elevate unlikely, low-impact scenarios into blockers merely because they are possible. Defer or omit them when appropriate, and focus checks on realistic failures and the requested outcome. This prioritization does not waive the critical correctness, isolation, audit, testing or explicit human-review requirements in this file; a low-frequency scenario with serious consequences can still require attention.

Record deferred scenarios worth revisiting concisely in `roadmap/deferred-edge-cases.md`; do not turn the list into a prerequisite for current work.

## 18.3 Deployed AWS verification guardrail

To conserve context and keep billable operations under direct human control, AI agents must not run
AWS/CDK deployed verification loops by default.

### AWS identity

Before any deployed AWS command, obtain approval for the target account, region and non-root
profile, then verify the caller identity. Stop if the approved identity is unavailable.

Default pattern:

```text
Agent prepares the exact command sequence.
User runs deploy, migration, seed, Cognito, endpoint, CloudWatch, and teardown commands in the CLI.
User pastes safe output.
Agent interprets the output, updates verification docs, and gives the next command sequence.
```

This includes commands such as:

```text
cdk deploy
cdk destroy
aws cloudformation ...
aws cognito-idp ...
aws logs ...
aws ssm ...
deployed curl checks against AWS endpoints
```

An agent may run deployed AWS commands only when the user explicitly says the agent should execute
them in this session, after the agent states the billable/resource impact. General approval to
proceed with a task is not enough to switch away from user-operated deployed verification.

## 18.4 After coding

Report:

```text
What changed
Files changed
Tests added/updated
Commands run
Any tests not run
Risks or follow-up work
```

If unable to run tests, say so clearly.

## 18.4 Task completion handoff

After every completed task or numbered prompt:

- update `roadmap/roadmap.md` with the result, remaining gaps and next task;
- run `npm run docs:status-check`;
- propose a git commit message in the final summary;
- if committing was requested or part of the workflow, commit only after verification passes.

## 18.5 Reusable solutions

The previous repository's solutions store and templates are not included in this extraction. Before
debugging a non-trivial problem, search the available documentation and relevant code for prior
findings. After a verified non-trivial fix with a reusable insight, offer once to capture it; do
not create a new knowledge store or persist a solution without the user's agreement.

---

# 19. High-Risk Areas and Stop Conditions

Work in these areas may proceed within the approved direction when the safeguards can be preserved
and verified. Examine the relevant design and implementation, add focused tests, and explain the
result and remaining risks. Stop and request human review if an explicit condition below would be
triggered or a critical safeguard cannot be preserved or verified. Before requesting review,
complete independent work and present the specific decision, proposal and consequences. Golden
Rule numbers (§2) are cross-referenced where applicable.

| High-risk area | Stop condition (stop if...) | Golden Rule |
|---|---|---|
| RLS policies | RLS bypass for convenience | #4 |
| Authorization | client-supplied identity or permissions trusted without verification | #5 |
| `place_bid(...)` / bid engine | bid engine rules moved into API handlers; accepted bid state updated outside the transaction boundary | #7 |
| Bid idempotency logic | duplicate idempotency key can create duplicate accepted bid | #7 |
| Winning-lot count logic | winning-lot counts updated outside the transaction boundary | #7 |
| Winning-lot limit enforcement | same bidder can exceed winning-lot limit through concurrency | #7 |
| `close_lot(...)` / `close_due_lots(...)` | lot appears bid-accepting after effective close time; close worker can close the same lot twice | — |
| Worker permissions / `SECURITY DEFINER` functions | broad worker access to application tables | #10 |
| Proof document access | proof documents publicly accessible | #9 |
| Proof/payment logging | sensitive proof/payment data logged | #9 |
| Email outbox | email sending inside bid/close transaction | #8 |
| Audit events / audit event schema | audit event omitted for an important state change | #11 |
| product scope | out-of-scope feature added without approval | #6 |

Stop for a change to an approved architecture decision or product scope, destructive action or
existing data whose preservation is unresolved, production infrastructure, or use of real client
data. Release acceptance and deployed AWS operations remain separate user decisions. Changes to
route exposure, schema, status transitions, privileges and authorization require appropriate design
checks and tests, but do not themselves require advance approval.

---

# 20. Task Selection

Read `roadmap/roadmap.md` at session start. It selects the current task and identifies any supporting reads.

---

# 21. Final Instruction

When in doubt, choose the safer, narrower implementation.

AuctionPro should be optimized for:

```text
correctness
client data protection
auditability
operational visibility
scope discipline
```

not for cleverness, broad feature count, or infrastructure novelty.

The AI agent’s job is not to build the fastest possible demo.

The AI agent’s job is to help build a trustworthy auction system, one verified vertical slice at a time.

---

# 22. AWS Agent Toolkit Guidance

- Prefer the AWS MCP Server for AWS interactions; it provides sandboxed execution, observability,
  and audit logging. If unavailable, use the AWS CLI directly.
- Before starting an AWS task, check whether a relevant AWS skill is available. Load the skill with
  `retrieve_skill` and prefer its guidance over general knowledge.
- When uncertain about specific AWS details such as API parameters, permissions, limits, or error
  codes, verify against documentation rather than guessing. State uncertainty explicitly if it
  cannot be confirmed.
- When creating infrastructure, prefer infrastructure as code with AWS CDK or CloudFormation over
  direct CLI commands.
- When working with infrastructure, follow AWS Well-Architected Framework principles.
- Do not use em dashes in AWS resource names or descriptions. Use hyphens instead.

## Secret Safety

- MUST load the `aws-secrets-manager` skill first for any secret, credential, API key, token, or
  password task.
- MUST NOT call `aws secretsmanager get-secret-value` or `batch-get-secret-value`, and MUST NOT hit
  the Secrets Manager Agent daemon directly.
- MUST use `{{resolve:secretsmanager:secret-id:SecretString:json-key}}` with `asm-exec` so the
  secret resolves at runtime without entering context.

### Approved Local Resolver

`scripts/asm-exec.js` is the only approved custom local resolver. It may call the AWS SDK
`GetSecretValue` operation solely to inject an explicitly named JSON field from one of these
approved development secrets into one child process:

```text
auctionpro/dev/database/admin
auctionpro/dev/database/app
auctionpro/dev/database/migrator
auctionpro/dev/database/worker
```

The resolver must reject all other secret identifiers, must not print or persist resolved values,
and must not be used for staging or production. Do not add direct SDK secret retrieval anywhere
else without a separately reviewed policy change.

For the approved generated database secrets only, `SecretString:postgres_url` is a resolver-only
derived field. It builds a URL for the local SSM tunnel at `127.0.0.1:15432`, database
`auctionpro`, and `sslmode=no-verify`; it never writes component credentials to disk or output.
The former guarded `db:setup:roles:dev` operation is not available in this extraction. If restored
after review, use the admin secret only for that operation; use the migrator,
app, or worker secret for all other role-specific commands.

### Explicit User-Approved Dev-Only Verification Exception

When the user explicitly authorizes it in the current session, an agent may use `asm-exec` with
only the approved named development secrets to pass a required value to a local verification
command. This exception applies only to an explicitly approved isolated development environment and does
not apply to staging or production.

Under this exception, the agent must:

- retrieve only the minimum named secrets needed for the approved command;
- avoid printing, logging, returning, committing, or persistently storing secret values;
- keep secret material out of command output, verification docs, and chat responses;
- use a non-interactive command path where the secret is consumed only by the intended local
  process; and
- report only redacted success/failure summaries.

For the same explicitly approved isolated development verification session, an agent may also create
ephemeral Cognito test users and generate their passwords and tokens. These values may exist only
in process memory or temporary files required by the verification command. The agent must not
print, log, return, commit, or persist them beyond the session, and must remove temporary token
files during cleanup.
