> **Task:** 03 - Review local isolation, identity and authorization boundaries.
> **Required reads:** `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/decisions/single-instance-client-deployment.md`, `docs/decisions/single-instance-extraction-inventory.md`, `roadmap/capability-acceptance-matrix.md`, and the task 01-02 evidence and triage records. Read relevant code and canonical specifications surgically.

## Outcome and capability links

Produce a reviewable design and evidence gap assessment for C02 and C04, informing C03, C10 and C14. This task is review and planning only; it does not authorize changes to authentication, roles, RLS, route exposure or infrastructure.

## Dependencies and scope

Use the baseline and triage; if either is incomplete, state the limitation and perform only independent review. Trace the actual staff and bidder paths from host resolution and identity through membership or profile checks, database context, role separation and tenant-aware access. Distinguish source inspection, existing test evidence and behavior demonstrated in a real browser.

## Work

1. Map trusted inputs and trust boundaries: domain/host selection, staff and bidder identity, session and callback, selected tenant, membership and permissions, request context and pooled `SET LOCAL` transactions. Identify the interaction between single-client installation and retained tenant isolation. Document current behavior and uncertainties with code/evidence references.
2. Inventory app, migrator and worker roles, ownership and RLS controls, including existing negative tests for absent/wrong tenant, cross-tenant and cross-user access, insufficient role, revoked membership and context reset. Identify gaps and review requirements without suggesting RLS bypass or broader grants.
3. Identify authentication and session risks for actual browser journeys, including callback/state, expiry, sign-out, revocation, credential handling and trusted origins. Capture SSE credential and stream reauthorization questions for the later SSE design; do not assume native EventSource supports authorization headers.
4. Describe the proposed boundaries, decisions, alternatives and tradeoffs needing human review, tests needed to prove them, and changes that would trigger a hard stop. Include domain and per-client resource/credential decisions that can be deferred and their release impact; do not assume local decisions approve production.
5. Produce a dated review artifact with traceable evidence, unresolved questions, explicit proposed decisions, reviewers unassigned unless named, and bounded implementation/test follow-ups. Separate an approved decision from a recommendation.

## Completion and handoff

The review is concrete enough for a human to evaluate affected security boundaries and test coverage. Request required review before any restricted changes. Update `docs/CURRENT_STATUS.md` to the next dependency-ready task (task 04 when appropriate) and run `npm run docs:status-check`. Review completion does not imply security or release acceptance.
