---
sidebar_position: 10.5
---

# Freshness: snapshots, hints and recovery

**Outcome:** explain why an open connection or a successful old request is not proof of current auction state. Read [the public catalogue request](./public-catalogue-request.md) first.

Maya sees a clock snapshot at 100 units. Lee then bids. The snapshot was a valid response when read, but it cannot by itself prove Maya's display is still current. PostgreSQL owns the state; a refresh hint can prompt an authoritative HTTP read, but the hint is not an auction decision.

**Implemented:** `apps/bidder-web/src/ui/lot-refresh.ts` assigns each refresh a generation. A later request supersedes an earlier one, and results after disposal are ignored. A failed load publishes an error; a later successful load can recover. `apps/bidder-web/tests/lot-refresh.test.ts` tests these controller cases. This mechanism does not establish that no committed change was missed or that the browser is fresh within a bound. The historical journey record leaves open browser verification for bidder refresh.

## The agreed direction is broader

**Agreed direction:** use SSE refresh hints, HTTP snapshots and ordered delivery checkpoints. A proposed flow establishes a stream before the initial snapshot, reconciles hints received during the read, and marks the display live only when an unexpired checkpoint and the snapshot have been reconciled. The checkpoint must travel through the same delivery path as the hints it covers. A separate heartbeat can succeed while the actual dispatcher is stuck.

```text
committed change → ordered delivery → hint → authoritative snapshot → reconciled display
                         └──────── checkpoint through the same path ────────┘
```

**Open review:** ordering, handoff, gaps, buffering, expiry, permissions, operations and the end-to-end bound are not settled or implemented. A transaction can allocate an identifier before another transaction but commit afterward, so identifier allocation order alone is not necessarily commit order. A commit-ordered database change stream is a candidate, not a selected implementation. Example checkpoint timings in the specification are evaluation starting points, not accepted targets.

If evidence expires, a hint may have been missed, or a snapshot fails, the agreed direction is to show potentially stale information, offer retry and disable bidding until freshness is restored. A reconnect or resumed tab needs renewed snapshot and delivery evidence. The server still checks bids and deadlines regardless of browser display.

**Check:** can an open SSE socket prove a stalled dispatcher delivered all earlier changes? No. **Does ignoring an older HTTP response prove no hint was lost?** No; it solves response ordering, a narrower problem.

Checked against `docs/architecture/live-updates.md`, the refresh code and tests, and the active feature and historical evidence on 2026-11-17. The checkpoint protocol and release acceptance remain open.
