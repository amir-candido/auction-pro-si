---
sidebar_position: 11
---

# Investigate failures safely

**Outcome:** form a hypothesis, locate evidence and state what remains unknown. These are synthetic thought exercises, not instructions to operate a deployed installation. Read [deployment and failure paths](./deployment-and-failure.md) first.

| Symptom | First question | Evidence to inspect locally | Limit |
| --- | --- | --- | --- |
| Snapshot looks stale | Did the authoritative fetch fail or get superseded? | `apps/bidder-web/src/ui/lot-refresh.ts` and `apps/bidder-web/tests/lot-refresh.test.ts` | Focused tests do not replace the outstanding browser checks or an implemented SSE freshness guarantee. |
| Request is rejected | Is it malformed, unauthenticated, forbidden or a business rejection? | The chosen route and its tests; trace the status and safe error body | Do not assume a rejected request made a durable audit record; inspect that path. |
| Transaction fails | Did the database commit or roll back? | Transaction helper and the relevant rollback tests | A simulated rollback does not establish deployed recovery. |
| Lot remains finalizing | Has its deadline passed and has an outcome been persisted? | `apps/api/src/close-worker.ts`, close tests and the close contract | A local worker invocation does not prove scheduling or the agreed one-lot operating model. |
| Email remains queued | Was work claimed, sent, retried or exhausted? | `apps/api/src/email-worker.ts`, outbox migrations and worker tests | Provider acceptance and inbox delivery are different observations. |

For each case write down the time, synthetic identifiers, version, observed result, expected result and next safe check. Avoid copying tokens, payment evidence or private URLs. Preserve the original evidence and avoid changing a real auction to test a hypothesis.

**Agreed direction:** operators need visible worker and backlog failures, independent PostgreSQL-aware backups and WAL, and rehearsed restore. **Open:** alert routing, owners, recovery targets, detailed permissions and restore evidence. See `docs/Architecture.md`, `docs/architecture/lot-closing.md` section 6 and release-readiness reference. An instance restart is not a restore test.

**Check:** a message provider accepts a send request. Has the recipient received it? Not necessarily. A failed notification also must not undo the already committed auction decision.

Checked against the working tree on 2026-11-17; no deployed operation or recovery has been exercised by this lesson.
