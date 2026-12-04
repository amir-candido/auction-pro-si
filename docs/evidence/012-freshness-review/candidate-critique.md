# SSE notification candidate: adversarial review

**Status:** Self-review, 2026-12-04. This is not an independent engineering review, an
implementation, or a test result. The [working review](freshness-review.md) contains the proposed
flow. No backend or schema exists to inspect. GitHub issue #12 was subsequently checked and updated.

| Finding | Consequence and practical response | Status |
| --- | --- | --- |
| Every bidding-related update refreshes every bidding view. | Each bid can trigger many snapshot requests. Under frequent bids, a view may repeatedly become stale before its read completes. Keep the broad scope as a starting candidate only; measure real browser and database behavior. If it cannot meet the targets, design and verify narrower routing instead of claiming it works. | Open; workload and capacity are unknown. |
| The marker's random value must be unavailable before its transaction commits. | If another database user can see it early, they may send a matching notification ahead of the actual marker and falsely advance freshness. Review query text and parameter visibility, logging, grants and the complete marker path; use a well-established secure random generator and do not expose or log the value. PostgreSQL commit ordering alone does not prove the whole scheme. | Open security review and tests. |
| Device sleep or scheduling pauses can prevent the browser from running an expiry timer. | Eight seconds cannot be promised as an unconditional real-time UI update while the browser is suspended. On resume and immediately before accepting a bid action, check whether evidence is still valid; if time cannot be established, disable bidding and recover. Test supported browser and device behavior. Server-side bid checks remain authoritative. | Open; no tested clock or lifecycle bound. |
| A clock sample is only useful with controlled clock error. | A database time jump, failover, or browser elapsed clock that pauses can make the suggested age calculation optimistic. Specify how discontinuities are detected, how uncertainty grows and when samples expire. Do not show live if those assumptions cannot be established. | Open proof and tests. |
| Global access changes do not take an auction lock. | A marker covering auction writes alone can miss suspension or staff revocation. Every relevant global writer needs the same ordered delivery path, and access must be rechecked with current permissions. Account changes must retain the existing principal lock order and avoid acquiring an auction lock. | Open writer, privilege and lock inventory. |
| A notification of any kind is visible to database users, and they can signal the channel. | Never put private details in it. An unrecognized message can be treated as a generic refresh; it must not count as a marker. Repeated bogus messages can disrupt availability, which should be bounded and observable. | Open threat and operational review. |
| The notification queue is part of the bid commit path. | Queue exhaustion can cause a valid bid attempt to fail and must be visible; a retry uses the same request key if the outcome is uncertain. Confirm full transaction rollback, monitoring and response in isolated tests. The selected architecture must not silently accept a bid without its required effects. | Open availability and transaction checks. |
| `LISTEN` is connection-scoped and messages missed during a disconnect are not replayed. | Lose live status when a listener is lost, invalidate its streams and repeat the stream/snapshot/marker sequence. Multiple API processes each need their own listener or a separately reviewed fan-out. | Open integration and restart tests. |
| A long-lived stream can outlast permission. | Close at credential expiry; recheck current database permission after relevant changes and before protected reads. Define an actual maximum delay and how an idle, stalled or disconnected delivery path is handled. The separate five-minute logout target for new requests does not automatically establish stream revocation timing. | Open access design and verification. |

## Result

The candidate is useful as a review starting point, but **is not ready to implement**. None of the
open items is a demonstrated defect in a running service; they are design risks and unverified
assumptions. The narrow next step is a separate engineering review of marker origin and clock/lifecycle
assumptions, followed by tests when a separately authorized backend and representative workload
exist. The owner accepted the initial timing targets and concluded #12 with the actual measured
bounds as implementation and release blockers. This review adds no new product scope or
architecture decision.
