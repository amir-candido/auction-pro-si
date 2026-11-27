---
sidebar_position: 11.4
---

# Recovering an installation

**Outcome:** explain what a restore must establish and why a backup file alone is not evidence of recovery. Read [deployment and failure paths](./deployment-and-failure.md) first.

Imagine Cedar's synthetic installation loses its instance and database volume during an auction. Restarting a container cannot recreate lost database data. The agreed direction calls for a PostgreSQL-aware base backup and a continuous, unbroken write-ahead log (WAL) archive stored privately off the instance. WAL records database changes; the restore procedure needs a usable base and the required archive chain.

```text
base backup + required WAL → restore on replacement → verify data and permissions
                           → reconcile decisions and outbox → authorized resumption
```

This is a recovery model, not a tested runbook. A complete rehearsal must include roles and RLS, audit records, bid and close behavior, and notification reconciliation. Bids after the last recoverable WAL may be lost. A restored outbox may have messages whose delivery occurred after the restored point; operators must consider safe retry and possible duplicates. Decide how to suspend an auction, communicate and reconcile before resuming.

**Open decisions:** acceptable data loss and downtime, retention, access, incident ownership and the operational procedure. Prior 15-minute and four-hour figures are unapproved planning candidates, not recovery guarantees. The architecture does not assume automatic failover. Monitoring must cover backup success, WAL freshness, storage, workers and alerts reaching an accountable operator; review and testing remain open.

## Synthetic investigation

Read `docs/Architecture.md` under “Recovery and operations” and the release-readiness checks C15 and C16. Write down (1) the last confirmed recoverable point, (2) which auction decisions might need reconciliation, (3) who can authorize resumption, and (4) what evidence would show the restored roles and policies work. For this exercise all answers are hypothetical; do not execute restore commands or use client data.

**Check:** a backup job reports success. Has recovery been proved? No. A restore rehearsal must validate the backup, WAL chain and operational checks. **Does restarting the application restore a lost volume?** No.

Checked against the architecture and feature artifacts on 2026-11-17. No backup, restore, recovery target or real auction has been verified by this lesson.
