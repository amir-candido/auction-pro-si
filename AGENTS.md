# AuctionPro agent instructions

AuctionPro is a timed-auction application: one provider-operated installation and database per client. The target has no tenant model; retain existing tenant controls until reviewed replacements are implemented and tested. This extraction is not production-ready. Use only synthetic data; see the [local development guide](docs/local-development.md). The central product question is: can this bidder safely and correctly participate in this auction right now?

Preserve existing uncommitted work.

## Golden rules

1. Work one bounded vertical slice at a time within the requested task and approved scope.
2. Do not change approved architecture decisions or product scope without approval.
3. Do not bypass PostgreSQL RLS or retire existing controls before their replacements are reviewed, implemented and tested.
4. Do not trust client-supplied identity or authorization claims. Authenticate and check current permissions and bidder ownership.
5. Do not move bid-engine rules into API handlers or accepted state outside the transaction boundary.
6. Do not send email inside bid, close, withdrawal or proof-review transactions.
7. Do not log proof contents, extracted text, private document URLs, payment evidence, full JWTs, secrets or access keys.
8. Do not grant broad worker permissions, weaken auditability or invent concepts that contradict canonical specifications.
9. Add or update tests for meaningful behavior, especially authorization-sensitive and auction-critical changes.
10. Track material defects as observed, proposed, implemented and verified; a test-writing task or approved design is not a verified fix.
11. Stop for the conditions below; deployed AWS verification is user-operated by default.

## Workflow

Read [handoff.md](handoff.md) for the current objective and next action; update it when those change.
The handoff is a navigation aid and does not replace the authoritative specifications or tracker.

Read the relevant specification, acceptance criteria, code and applicable design contracts before implementation. Use the issue body as the spec for a clear, bounded issue; no separate grilling, spec or issue is required for routine work. For a feature or unresolved product decisions, follow [grill-me](.agents/skills/grill-me/SKILL.md) and [grilling](.agents/skills/grilling/SKILL.md), synthesize a versioned product spec with [to-spec](.agents/skills/to-spec/SKILL.md), and propose [small tickets](.agents/skills/to-tickets/SKILL.md) with outcomes, acceptance criteria and genuine blockers. Ask only decisions needing user judgment; present the breakdown for review before publishing. Record agreed testing seams in the spec or issue and reuse them. Adapt the upstream skills to these repository rules; the [license](.agents/skills/MATT-POCOCK-LICENSE) is included, from `mattpocock/skills` revision `bbadaa631c37af594e5a05c9cefacd9956136b18`.

Implement one issue at a time using [TDD](.agents/skills/tdd/SKILL.md): write one meaningful behavioral test, run it and record the observed failure; implement the minimum to pass, then refactor while green before the next test. An existing failing test can establish the red step if it exercises the defect; run it and record the observed failure. Database function and privilege boundaries are valid test seams. Use appropriate checks for investigation and documentation changes rather than artificial tests. Follow the testing requirements below and update canonical documentation after verified durable changes.

## Anti-bloat rules

- Cover real edge cases, but do not add speculative abstractions, defensive checks for impossible
  states, or fallback paths for scenarios that cannot occur. Code beyond the requirement is bloat,
  not thoroughness; focus discussion and implementation on scenarios supported by requirements or
  evidence.
- Prefer existing files and patterns; create a new file only when it has a concrete purpose. Do not create `utils/`, `helpers/` or `types/` dumping grounds.
- Add abstractions, interfaces or indirection only when they solve a concrete problem; do not add them merely to anticipate more implementations or callers.
- Prefer the standard library or an existing dependency when suitable; add a dependency only for a concrete need.
- Do not make fixed values configurable without a real need; use a clearly named constant when appropriate.
- Validate at boundaries and add defensive branches for plausible failures; do not add checks for states excluded by an enforced contract.
- Remove commented-out code. Record material TODOs and deferred work, including the reason, in the relevant issue or transition ledger.
- Remove code made unreachable by the change when safe, and use meaningful names and the existing repository structure.
- Keep adjacent work outside the task; record it in the relevant issue or transition ledger when it is material.

## Completion checklist

- Confirm the change meets the applicable acceptance criteria and review changed files for unintended scope.
- Run checks appropriate to the change, including applicable lint or type checks; report commands, results, limitations and checks not run. Run `npm run docs:status-check` after documentation changes.
- Update relevant documentation when behavior or commands change. Record verification evidence in the relevant issue or transition ledger when applicable.
- For a defect, retain a passing regression test and record the test, commands, results and limitations. A fix may be **locally verified** on the working tree; record its commit when one exists and verify that it contains the tested fix before describing the committed fix as verified.
- Run applicable feature readiness checks before claiming its outcome; a marker check does not establish that tests ran or passed. Distinguish implementation, verification and release acceptance.
- Commit only on request and after verification.

## Current work and issue tracker

The [tenant-free spec](specs/001-tenant-free-transition/spec.md), [plan](specs/001-tenant-free-transition/plan.md) and [task ledger](specs/001-tenant-free-transition/tasks.md) retain existing transition decisions, open work and evidence until mapped. After the new product spec is drafted, map and review every open item, dependency, acceptance condition and defect against the spec and/or GitHub issues, preserving evidence and status. The ledger becomes historical only after that mapping is complete and checked. For a mapped item, the GitHub issue owns live status and the ledger retains its link and history; continue using and updating the ledger for unmapped items. A test-writing task or proposed direction does not close a defect.

GitHub Issues in `amir-candido/auction-pro-si` is the intended tracker. Verify repository and access before writes; use native dependency links where available or list blockers. Do not close or change an existing issue merely because a spec or breakdown was drafted. Use existing labels where practical. `npm run transition:regression-check` is a separate marker gate for known TODO regressions; run actual applicable database and API suites against a disposable synthetic setup and role checks separately.

## Canonical architecture

Follow [the architecture overview](docs/Architecture.md) and read the applicable [bid](docs/architecture/bid-transaction.md), [closing](docs/architecture/lot-closing.md), [database and authorization](docs/architecture/database-and-rls.md), and [auction rules](docs/architecture/auction-rules.md) contracts. The transition spec's approved direction overrides legacy tenant-specific examples; the agreed auction-row locking direction and detailed protocol remain under review. PostgreSQL remains the durable source of auction truth. Reconcile verified durable changes into canonical documents. [Evidence](docs/evidence/) is historical; [release readiness](docs/release-readiness.md) is not an active task list.

Keep installation infrastructure, credentials, access and storage separated; validate trusted hosts without selecting a business by host. Cognito establishes identity; PostgreSQL determines active permissions and bidder ownership. Keep bidder and staff pools separate and preserve provider/pool/subject identity. Runtime roles must not own protected tables or bypass RLS. Preserve narrow worker access, referential integrity, and transaction-local context using `SET LOCAL`; review keys, policies, grants and transaction boundaries together. Use migrations for schema changes. Protect proof documents with private, encrypted, installation-scoped storage, restricted short-lived access, upload validation and required access audits. Audit history is product data; logs are not a substitute.

## Product scope boundaries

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
- public third-party API;
- AI catalogue generation;
- customer-facing AI assistant;
- internal Copilot/support assistant.

Invoicing, payment collection, seller settlement and staggered scheduling are first-release requirements,
but their detailed workflows remain to be specified and reviewed. The method of payment collection
is undecided; this scope decision does not authorize automatic payment capture.

If a requested implementation appears to require one of the excluded capabilities, stop and ask for clarification.


## Testing

AI-generated code must include or update tests when changing meaningful behavior.

### Test categories

Use the applicable categories:

- unit tests;
- API integration tests;
- database/RLS tests;
- transaction tests;
- concurrency tests;
- worker tests;
- end-to-end tests;
- security/authorization tests.

### Critical test areas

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


Use structured logs without sensitive content. Monitor critical paths, including bid errors, latency and rejection spikes; API/worker failures; database and connection pressure; closing failures and stuck finalizing lots; email failures and backlog; proof upload failures; and WAF block spikes.

## Stop conditions

Work may proceed autonomously within approved direction when safeguards can be preserved and verified. If a condition below applies, complete independent work, present the concrete decision and consequences, and request review; do not treat ordinary schema, exposure, status, privilege or authorization changes as requiring advance approval when design checks and tests suffice.

| Area | Stop before proceeding if the proposed change would, or the agent cannot avoid or verify that it will not: |
|---|---|
| RLS and authorization | bypass RLS, trust unverified client identity or permissions, or remove existing controls before reviewed and tested replacements exist. |
| Bid, close and concurrency | move bid rules into API handlers; update accepted state or winning counts outside their transaction; permit duplicate bids, limit breaches or late bids; or make closing non-idempotent. Add missing tests as part of the task. |
| Workers, proof and audit | grant broad worker access; expose private proof; log sensitive content; omit required audit; or send email within business transactions. |
| Scope and operations | change an approved architecture decision or scope without approval; perform a destructive operation or act on data whose preservation is unresolved; use real client data; or act on production infrastructure. |

Stop if a critical safeguard cannot be preserved or verified. Release acceptance and deployed AWS operations are separate user decisions. Resolve conflicts among explicit user decisions, the transition spec and canonical architecture before implementation; do not silently substitute a legacy example for the tenant-free target. If implementation evidence contradicts an accepted spec or issue, pause affected work, record the evidence and propose a correction. Ask for a decision when product scope, an approved architecture decision or another stop condition is involved; continue independent work in the meantime.

## Deployed AWS verification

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


## AWS and secret handling

Prefer the AWS MCP Server for AWS interactions when available, otherwise use the AWS CLI. Before AWS work, read applicable available AWS skills. Verify uncertain API parameters, permissions and limits; prefer CDK or CloudFormation for infrastructure and follow AWS Well-Architected principles. Use hyphens, not em dashes, in AWS resource names or descriptions.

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


## Final instruction

Choose the safer, narrower implementation. Optimize for auction correctness, client data protection, auditability, operational visibility and scope discipline. Deliver one verified vertical slice at a time.
