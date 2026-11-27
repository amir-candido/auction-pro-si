---
sidebar_position: 11.2
---

# Follow a notification through the outbox

**Outcome:** explain the boundary between an auction decision and email delivery. Read [closing and failure recovery](./closing-worker.md) first.

When Maya wins a fictional lot, the close transaction may queue a notification as part of its durable work. A separate worker claims queued work, renders and sends a message, and records the result. The transaction must not wait for email delivery: a provider outage cannot undo a committed outcome.

```text
business transaction → durable outbox row → worker claim → provider → recorded result
```

A retry can happen after a network failure or worker restart. Deterministic deduplication prevents certain duplicate outbox records, but it does not automatically establish exactly-once email delivery across every failure boundary. For example, a provider could accept a send while the worker loses the response before recording success. Operators must understand and reconcile such uncertainty. A provider's acceptance also does not prove inbox delivery.

## Trace the implementation and evidence

**Implemented:** `apps/api/src/email-worker.ts` has a worker handler, injected sender and database client for tests, a bounded claim loop and result handling. Search for `claim_email_outbox_batch` in the ordered migrations: migration `065_invoice_email_snapshot_and_claim_identity.sql` replaces the claim function and grants execution to the worker role. Examine later migrations and the relevant template before generalizing.

`apps/api/tests/email-worker.test.ts` uses stubs to exercise sends, retries, failure and time-budget behavior. `packages/db/tests/email-outbox-schema.test.js` separately covers database grants, concurrent claims, recovery and transitions. These tests address different boundaries. A stubbed send does not contact SES or establish provider or inbox delivery. **Recorded gap:** the release-readiness reference records an unresolved SES 403 for staff summary/digest delivery; other message acceptance does not resolve it.

**Agreed direction:** reviewed non-Lambda adapters, narrow database permissions, visible failures and backlog, and tested alerts are required. Scheduling, operating ownership and end-to-end delivery evidence remain open. Never put private proof, secrets, tokens or raw private document URLs in a lab or diagnostic output.

**Check:** Maya's outcome is committed but email is retrying. Is the outcome rolled back? No. **Does a sent status prove she read it?** No; distinguish the recorded send result, provider acceptance, delivery and reading.

Checked against the working tree, `docs/architecture/lot-closing.md` and the active feature and historical evidence on 2026-11-17. This lesson is not operational or release acceptance.
