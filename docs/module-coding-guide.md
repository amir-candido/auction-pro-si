# AuctionPro module coding guide

The owner accepted this guide as a framework for future AuctionPro work on 2026-12-17. It uses the existing auction management module as a reference, combining existing safeguards with implementation conventions. It does not approve a new architecture, resolve open feature decisions, change existing interfaces or establish release readiness. Applicable product specifications, reviewed feature contracts and [agent instructions](../AGENTS.md) take precedence. Where a convention conflicts with an accepted contract, retain the contract and resolve the conflict through review.

## Product and implementation context

AuctionPro is software for businesses running timed online auctions. Each client has a separate provider-operated installation and PostgreSQL database. Staff prepare auctions and manage operations; bidders browse, register and eventually bid. Each lot has a closing deadline, which may be extended under soft-close rules. A central product question is whether a bidder can safely and correctly participate in an auction at the time of a bid.

The planned system comprises separate staff and bidder web applications, an Express API, PostgreSQL and background workers. Cognito establishes identity; PostgreSQL determines current access and is the durable source of auction truth. The API and database are being rebuilt. Auction management and a protected registration read have local implementations; many other workflows and detailed transaction protocols remain under review. The bidder application also contains simulated workflows. Local implementation and synthetic tests do not establish deployed or release readiness.

The [architecture overview](Architecture.md) maps the accepted direction, detailed contracts and unresolved decisions. The [first-release specification](../specs/001-first-release/spec.md) defines product outcomes. Use synthetic data for development and verification.

## The reference slice

The current auction management slice allows staff to create and edit drafts, publish them, edit published details, and delete eligible drafts. Bidders can read published auction information. It does not implement the bidding or lot-closing lifecycle. **Do not use publication as an implementation template for bidding, closing, payments, proof review or workers.** In particular, do not copy its optimistic version check or lock order as the concurrency protocol for bid or close operations; use the applicable reviewed contracts and resolve their open decisions first.

```text
Staff screen -> auction HTTP client -> authenticated session -> Express API
    -> identity-scoped transaction -> PostgreSQL operations, RLS and audit

Bidder public screen -> Express public routes -> restricted public database role
    -> PostgreSQL published-auction rows
```

For example, the first Save draft sends the editable details and version to the API. After authentication and runtime parsing, the API creates and saves the draft in one transaction. The database checks the active staff actor, applies the save and writes audit events. Subsequent edits use a version check to detect stale data. Publishing checks the saved auction and current time under the database lock. After a successful write, the screen refreshes the list and reports a refresh failure separately from a failed write.

The code can be followed through the [staff screen](../apps/staff-web/src/auctions/auctions.tsx), [auction client](../apps/staff-web/src/auctions/auction-client.ts), [staff session](../apps/staff-web/src/staff-session.ts), [API routes](../apps/api/src/auctions/routes.ts), [database calls](../apps/api/src/auctions/queries.ts) and [database interface](../apps/api/db-reference/publication-contract.md). The [HTTP contract](../apps/api/src/auctions/README.md) describes the wire interface. These links refer to the current working tree; historical migrations show earlier forms of the operations.

## Responsibilities to carry forward

### Organize around a capability

Keep a feature's user workflow, HTTP operations, database interface and meaningful tests easy to find. Name operations after the domain action, such as publishing an auction. Share mechanisms such as the staff session when multiple features need them. Introduce a new layer, abstraction or file when it solves a concrete problem, not merely to give every module the same shape.

For a new capability, define its public interfaces and own its workflow, wire contract, runtime request parsing, database operations and tests. Other capabilities should depend on those public interfaces or explicitly shared mechanisms, not another capability's implementation files. Give each shared mechanism an identifiable owner and interface. The existing staff session and identity transaction are examples; a shared error envelope or audit writer is not implied to exist. Introduce a shared abstraction for a concrete second consumer or a documented architectural need. These dependency conventions guide future work; existing files do not necessarily conform.

At the UI-to-API boundary, public interfaces include the documented HTTP contract and its request and response shapes, plus exported client operations where a client is provided. At the API-to-database boundary, they include the named database operations or other documented database interface and its privileges. Shared mechanisms expose their documented interface. Route and query implementation files are internal; another capability should not import them as its integration point.

The auction screen currently owns substantial editing and workflow state. That is a reason to watch its comprehensibility as it grows, not a requirement to reproduce its size. The database function `save_draft` also handles published edits; its historical name is not a naming convention for new operations.

### Give the interface and the server distinct jobs

The UI owns presentation, editing state and immediate guidance. It should show loading, success and actionable failure states, preserve edits where appropriate, and distinguish an unsuccessful write from a committed write whose follow-up refresh failed. Client-side checks help users; they do not grant permission or decide durable outcomes.

Use explicit request and response shapes. Shared TypeScript types document the intended wire format, but do not validate arbitrary HTTP input or database output. Parse untrusted requests at runtime; validate behavior and response projections at meaningful boundaries. For example, auction monetary values travel as strings to preserve precision. The appropriate representation and validation for another feature depend on its contract.

Some rules appear in more than one layer for different purposes: the UI provides feedback, the API enforces the request format, and the database enforces authoritative state and business constraints. When a rule changes, review each affected boundary and its tests for drift. Avoid creating a second authority for an auction decision.

Each capability's reviewed feature contract must include a rule-authority matrix or equivalent table for its consequential rules and response projections. Identify the authoritative decision, advisory UI behavior, request validation, applicable database invariant, response projection and tests; mark inapplicable cells explicitly. The following abbreviated matrix illustrates the format:

| Example rule | Authority and database invariant | API boundary | UI behavior | Evidence |
| --- | --- | --- | --- | --- |
| Auction version | Database checks the expected version under the auction lock before saving. | Parses the version and maps the database conflict to HTTP 409. | Requires a list reload and reselection before another write. | Database/HTTP stale-version and editor recovery tests. |
| Publication details | Database validates the current saved values before publication. | Parses the request and maps invalid details to HTTP 400. | Gives immediate guidance before the request. | Database/HTTP validation and UI guidance tests. |

These are examples, not a claim that every rule belongs in every layer. Record intentionally inapplicable cells. Public and other restricted responses need an explicit field projection and contract tests appropriate to their audience; TypeScript alone cannot prove the returned fields.

The publication row describes the **current** 400 mapping, including invalid details already stored in a draft. It does not establish 400 as the default for invalid persisted state: a future feature's reviewed contract must choose its mapping according to the outcome and context, which may call for a domain-state or conflict response. Changing publication's existing response is a separate contract decision.

### Authenticate identity and check current access

Authenticate requests at the API boundary, using the appropriate staff or bidder identity configuration. Do not trust identity, ownership or permission claims supplied by the client. Pass verified identity into a transaction-local database context; PostgreSQL checks current permissions and ownership for the operation. The shared [identity transaction](../apps/api/src/db/identity-transaction.ts) illustrates context setup and connection handling.

Protect data through the applicable grants, RLS policies and narrowly scoped operations. Runtime roles must not own protected tables or bypass RLS. Public reads use a separate restricted role and an explicit response projection; a UI hiding a record is not an access control. Bidder-owned records and private proof need their own reviewed ownership and access rules, not a copy of the public auction policy. Review roles, policies, grants and transaction boundaries together.

The security boundary requires these invariants:

- Set only verified provider, pool and subject as transaction-local context inside the transaction; never accept the client's identity or permission claims as authority.
- Perform current authorization and the protected operation within the same transaction, under the applicable isolation and locking contract. Test how suspension and ownership changes take effect.
- Prevent identity context from leaking through pooled connections, including error paths; verify reset and connection disposal behavior.
- Runtime roles neither own protected tables nor bypass RLS. Workers use a separate, narrowly granted principal, not a staff or bidder session.
- Test actual allowed and denied operations using effective privileges and policies, including inactive or unmapped identities and cross-owner access where applicable. A policy's existence alone is not evidence of enforcement.

### Keep decisions, state changes and audit coherent

Identify the authoritative decision, the data it depends on and the transaction boundary before implementing an operation. Auction publication uses a database operation to check current staff access and the auction version, update state and record audit within one transaction. Optimistic version checks are appropriate for this editor; other workflows may require different concurrency controls.

Bid and close operations must follow their own reviewed contracts: keep bid rules and accepted state inside the transaction, preserve correctness under concurrent requests and retries, and do not make closing non-idempotent. Do not infer their lock order or protocol from publication. Workers require narrow privileges. Email and other external delivery must remain outside bid, close, withdrawal and proof-review transactions. Audit is product data; logs are not a substitute. The approved deletion of a never-published draft and its auction and lot audit is a specific exception, not a general retention rule.

Do not make external network or provider calls inside a database transaction. Complete any necessary external read or validation at a reviewed boundary, and commit durable intent for required post-commit effects before their reviewed worker or delivery path acts. If a feature cannot meet this rule, resolve the design through review rather than assuming an exception.

When a business decision requires a notification or other reviewed asynchronous effect, commit the required durable intent with the decision and audit, then deliver after commit through the feature's reviewed worker interface. The accepted [notification direction](architecture/notifications.md) uses an outbox intent for registration approval, with uniqueness, narrow worker access and explicit uncertain-send handling; this design is not yet implemented or verified. Consumers must handle repeated claims and completion safely. An external provider may accept a message before a timeout, so do not assume exactly-once email delivery or automatically resend an uncertain send: follow the reviewed resolution and retry policy. Other external effects require their own delivery contract rather than an assumption that the email protocol fits.

**Audit policy and exception:** Runtime audit writes are insert-only, except that the restricted draft-deletion operation may remove a never-published draft and its auction and lot audit together. Verify the exception, related-record protection and normal retention through database and authorization tests. The feature contract must specify who can read its audit, what they can see, and its retention and integrity requirements; do not infer universal audit read access or immutability from this example. Full audit tamper resistance remains a separate verification item.

For publication, runtime callers write audit through narrowly executable database functions rather than direct audit-table grants; runtime roles cannot directly update or delete those rows. The restricted draft-deletion function is the named exception path. For a new feature, document and test its exact audit write interface and effective privileges; do not grant runtime roles direct update or delete access to audit history. Any further exception requires its own reviewed policy.

Use ordered migrations for database changes. Review ownership, effective privileges, RLS, transaction semantics and audit together, and verify both new installations and upgrades when applicable. Generated database reference material describes the resulting schema; migrations are the change source.

### Handle failures at the boundary that understands them

Map expected domain and authorization outcomes to useful responses without exposing sensitive database details. Preserve meaningful distinctions for the caller. For example, the auction client treats a 409 as a conflict requiring reload and reselection; it does not claim every conflict has the same cause. Do not log secrets, full tokens, proof contents, extracted text, private document URLs or payment evidence.

For new contracts, document stable domain outcomes and their HTTP mappings, including which cases intentionally share a response to protect information. Propose stable machine-readable codes where clients need to distinguish outcomes; do not introduce distinctions that conflict with a reviewed shared response. A reload-and-reselect flow is this editor's policy, not the universal meaning of 409. The current auction 409 body is a generic message and has no stable domain code; adding one would be a separate contract change. Never expose database constraint names or sensitive details. Specify retry, replay and idempotency behavior for each consequential operation in its reviewed contract; do not assume every operation needs the same key or that a retry is always safe. Closing must be idempotent and safe under concurrency and unknown commit outcomes.

### Verify behavior, not just structure

For an implementation issue, follow the repository's test-first workflow: add a meaningful behavioral test, observe and record its failure, implement the smallest change that passes, and refactor while green. Select the relevant unit, API, database/RLS, transaction, concurrency, worker, authorization and end-to-end seams from the feature contract. Test access denials and transaction behavior alongside the normal journey when relevant. Use synthetic data and record commands, results and limitations.

The auction tests include client operations, editor conflict recovery, HTTP and database behavior, authorization and concurrency. Their presence does not prove they passed in a particular environment. Browser verification and deployed verification are separate from local tests; an accepted design is not an implemented or verified feature. Deployed AWS verification is user-operated by default under the repository instructions.

For each capability, record which evidence applies and why any item is not applicable or remains open:

- HTTP contract and runtime parsing tests, including relevant response projections.
- Database/RLS and effective-privilege allow and denial tests, including ownership and identity-context cleanup where applicable.
- Transaction, audit, rollback and conflict tests; concurrency and retry/idempotency tests when the contract requires them.
- Worker, durable-intent, replay and external-delivery failure tests where applicable.
- Fresh-install and upgrade migration checks for schema changes, including grants, ownership and RLS.
- A synthetic end-to-end journey appropriate to the slice, with browser and deployed checks separately identified when applicable.

Record evidence in the issue-specific location under [docs/evidence](dev-workflow.md#evidence-organization), linked from the owning task or issue: revision or working-tree state, commands, observed results, environment and limitations. Local verification means the identified local checks actually passed for the described state; deployed verification requires separately recorded deployed checks. Neither alone constitutes release acceptance. Record deferred checks rather than reporting a capability as fully verified.

## Boundary traces for review

These traces illustrate what an implementer must identify; only the first three describe the existing publication slice.

1. **Save:** Staff UI sends editable fields and version; the session attaches the token. The API authenticates, opens an identity-scoped transaction and parses the body. The database resolves current staff access, checks the version under lock, updates the auction and writes audit. Commit precedes the response; a separate list read supplies the refreshed projection. If that read fails, the UI reports that the write succeeded.
2. **Denied staff access:** A valid identity without a current active staff mapping is denied by the database boundary; the API maps the denial to 403 and the auction client displays an inactive-account message. Database error details and submitted content are not returned. Invalid or missing tokens receive 401 before the operation.
3. **Conflict:** A stale save fails the database's version check; the API maps it to the current generic 409 response, and the editor requires reload and reselection. The same 409 can cover other unavailable or invalid states. A future stable error code is a proposal, not current behavior.
4. **Required notification - accepted direction, not implemented:** Commit a decision, audit and unique outbox intent together. A narrowly authorized worker claims committed work, sends outside the transaction and records its result. Duplicate claims and stale completions must be safe; ambiguous provider acceptance goes to the reviewed uncertainty process, not automatic resend.
5. **Migration review:** Add an ordered migration; inspect function/table ownership, effective runtime grants, forced RLS and policies together. For database functions, review whether `SECURITY DEFINER` is needed, its owner and fixed `search_path`, and effective execute grants, including public access. Run applicable authorization and behavior tests on a fresh schema and an upgrade from the prior state, regenerate the reference and record evidence.
6. **Bid/close boundary:** Publication's version conflict protects an editor from stale writes. It does not establish bidder idempotency, decision-time checks, winning-count correctness or a bid/close lock order. Implement those only against the reviewed bid and close contracts and their concurrency tests.

## Applying this guide to another module

1. Identify the bounded user outcome and read its acceptance criteria, applicable architecture and current code. Resolve conflicts or open product and architecture decisions before affected implementation.
2. Trace the normal request or worker journey and identify trusted identity, current authorization, authoritative state, transaction and audit boundaries. Choose the smallest structure that makes those responsibilities clear.
3. Record meaningful test seams and implement one behavior at a time. Include required security, concurrency and failure behavior for the feature; do not transplant publication's tests or locking protocol mechanically.
4. Review changed interfaces and permissions together, run applicable checks, update durable documentation and record evidence and remaining verification. Distinguish local implementation, local verification and release acceptance.
