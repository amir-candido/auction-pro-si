# AuctionPro agent instructions

AuctionPro is a timed-auction application: one provider-operated installation and database per client. The API and database are being rebuilt and are not production-ready. Use only synthetic data during development and verification. Initial deployments target AWS EC2 through CI/CD. The central product question is: can this bidder safely and correctly participate in this auction right now?

Preserve existing uncommitted work.

## Communication

Use concise, direct, affirmative wording. State the current situation or action positively when
possible, and use negative phrasing only when it communicates a material limitation or distinction.
Focus updates and discussions on the requested feature and its normal workflow. Do not raise
improbable scenarios or out-of-scope concerns unless they are necessary to complete the task
safely, required by an accepted contract, or supported by concrete evidence. Respect decisions
the owner has already made and do not repeatedly raise deferred concerns.

Do not put development-status notices in the UI, such as statements that features are not yet
implemented or enforced. Track implementation and verification status in project documentation.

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

Read the accepted [module coding guide](docs/module-coding-guide.md) once per session before
implementation work, and apply it throughout that session. Continue to read the relevant task,
specifications and contracts as needed; they and these instructions take precedence over the guide.

Start with the common, practical path that lets the user complete the intended outcome. Address an exceptional case when it is needed to keep that path safe and correct, is required by an accepted contract, or is supported by a real user need or evidence. Otherwise leave it out of the current scope; revisit it when a concrete need arises. Preserve the safeguards and stop conditions in this file.

For a selected design, research the common practical approach enough to inform the slice. Prefer official documentation and tutorials, such as AWS guidance when relevant, and verify consequential technical claims against authoritative sources. Use external examples as input, not as product scope; focus findings on the current outcome and decisions, and avoid expanding work for unsupported exceptions. Scale research to the task.

Read [handoff.md](handoff.md) for the current objective and next action; update it when those change.
The handoff is a navigation aid and does not replace the authoritative specifications or tracker.

For story work, use `issues/story-<ID>-<short-name>/` for a local task router and focused
task files, as described in [the development workflow](docs/dev-workflow.md#story-folders-and-review-evidence). Story IDs are distinct from GitHub issue numbers.
Read the current task and its relevant supporting contracts just in time. A folder does not itself
authorize its tasks; preserve the owner's scope and decisions. A self-contained issue need not have
a folder. GitHub Issues remains the intended tracker.

For each future issue, create an issue-specific folder under `docs/evidence/` for its evidence;
follow the [evidence organization convention](docs/dev-workflow.md#evidence-organization).

Read the relevant specification, acceptance criteria, code and applicable design contracts before implementation. Use the issue body as the spec for a clear, bounded issue; no separate grilling, spec or issue is required for routine work. For a feature or unresolved product decisions, follow [grill-me](.agents/skills/grill-me/SKILL.md) and [grilling](.agents/skills/grilling/SKILL.md), synthesize a versioned product spec with [to-spec](.agents/skills/to-spec/SKILL.md), and propose [small tickets](.agents/skills/to-tickets/SKILL.md) with outcomes, acceptance criteria and genuine blockers. Ask only decisions needing user judgment. Record agreed testing seams in the spec or issue and reuse them. Adapt the upstream skills to these repository rules; the [license](.agents/skills/MATT-POCOCK-LICENSE) is included, from `mattpocock/skills` revision `bbadaa631c37af594e5a05c9cefacd9956136b18`.

For a selected task with an agreed outcome, choose routine implementation details and sequence work autonomously within accepted scope, architecture, contracts and safeguards. Request owner review when a decision changes accepted product outcomes or architecture, introduces excluded scope, conflicts with an accepted decision, or meets a stop condition; present the decision and its consequences. Review a proposed issue breakdown before publishing when it introduces new product scope or unresolved product decisions. A breakdown that only organizes already approved work may be prepared and published without another review, subject to the tracker rules and existing authorization. A breakdown does not itself authorize implementation.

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
- Remove commented-out code. Record material TODOs and deferred work, including the reason, in the relevant issue.
- Remove code made unreachable by the change when safe, and use meaningful names and the existing repository structure.
- Keep adjacent work outside the task; record it in the relevant issue when it is material.

## Completion checklist

- Confirm the change meets the applicable acceptance criteria and review changed files for unintended scope.
- Run checks appropriate to the change, including applicable lint or type checks; report commands, results, limitations and checks not run.
- Update relevant documentation when behavior or commands change. Record verification evidence in the relevant issue when applicable.
- For a defect, retain a passing regression test and record the test, commands, results and limitations. A fix may be **locally verified** on the working tree; record its commit when one exists and verify that it contains the tested fix before describing the committed fix as verified.
- Run applicable feature readiness checks before claiming its outcome; a marker check does not establish that tests ran or passed. Distinguish implementation, verification and release acceptance.
- Commit only on request and after verification.
- When reporting a completed task, state what is next and propose a Git commit message.

## Current work and issue tracker

The [first-release spec](specs/001-first-release/spec.md) records accepted product outcomes.
A test-writing task or proposed direction does not close a defect.

GitHub Issues in `amir-candido/auction-pro-si` is the intended tracker. Verify repository and access
before writes; use native dependency links where available or list blockers. Do not close or change
an existing issue merely because a spec or breakdown was drafted. Use existing labels where practical.

## Canonical architecture

Follow [the architecture overview](docs/Architecture.md) and read the applicable [bid](docs/architecture/bidding-and-closing.md#bid-transaction-contract), [closing](docs/architecture/bidding-and-closing.md#lot-closing-contract), [database and authorization](docs/architecture/database.md#database-and-authorization-contract), and [auction rules](docs/architecture/bidding-and-closing.md#auction-rules-contract) contracts. The agreed auction-row locking direction and detailed protocol remain under review. PostgreSQL remains the durable source of auction truth. Reconcile verified durable changes into canonical documents. [Evidence](docs/evidence/) is historical; [release readiness](docs/release-readiness.md) is not an active task list.

Keep installation infrastructure, credentials, access and storage separated; validate trusted hosts without selecting a business by host. Cognito establishes identity; PostgreSQL determines active permissions and bidder ownership. Keep bidder and staff pools separate and preserve provider/pool/subject identity. Active staff have all staff privileges; bidders access their own permitted records. Runtime roles must not own protected tables or bypass RLS. Preserve narrow worker access, referential integrity, and transaction-local context using `SET LOCAL`; review keys, policies, grants and transaction boundaries together. Use migrations for schema changes. Protect proof documents with private, encrypted, installation-scoped storage, restricted short-lived access, upload validation and required access audits. Audit history is product data; logs are not a substitute.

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

Invoicing, payment collection, seller settlement are first-release requirements,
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
- inactive staff are denied;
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
- proof document access respects bidder ownership and active staff status.


Use structured logs without sensitive content. Monitor critical paths, including bid errors, latency and rejection spikes; API/worker failures; database and connection pressure; closing failures and stuck finalizing lots; email failures and backlog; proof upload failures; and abusive traffic and request-limit blocks.

## Stop conditions

Work may proceed autonomously within approved direction when safeguards can be preserved and verified. If a condition below applies, complete independent work, present the concrete decision and consequences, and request review; do not treat ordinary schema, exposure, status, privilege or authorization changes as requiring advance approval when design checks and tests suffice.

| Area | Stop before proceeding if the proposed change would, or the agent cannot avoid or verify that it will not: |
|---|---|
| RLS and authorization | bypass RLS, trust unverified client identity or permissions, or remove existing controls before reviewed and tested replacements exist. |
| Bid, close and concurrency | move bid rules into API handlers; update accepted state or winning counts outside their transaction; permit duplicate bids, limit breaches or late bids; or make closing non-idempotent. Add missing tests as part of the task. |
| Workers, proof and audit | grant broad worker access; expose private proof; log sensitive content; omit required audit; or send email within business transactions. |
| Scope and operations | change an approved architecture decision or scope without approval; perform a destructive operation or act on data whose preservation is unresolved; use real client data; or act on production infrastructure. |

Stop if a critical safeguard cannot be preserved or verified. Release acceptance and deployed AWS operations are separate user decisions. Resolve conflicts among explicit user decisions, the product spec and canonical architecture before implementation. If implementation evidence contradicts an accepted spec or issue, pause affected work, record the evidence and propose a correction. Ask for a decision when product scope, an approved architecture decision or another stop condition is involved; continue independent work in the meantime.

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

- Do not print, log, return, commit or persist secret values in source, command output, files or chat.
- Do not call `aws secretsmanager get-secret-value` or `batch-get-secret-value`, or directly access
  the Secrets Manager Agent daemon. Review a secure secret delivery design before implementation.
- Use least privilege and retain the separate application, migration and worker boundaries.

## Final instruction

Choose the safer, narrower implementation. Optimize for auction correctness, client data protection, auditability, operational visibility and scope discipline. Deliver one verified vertical slice at a time.
