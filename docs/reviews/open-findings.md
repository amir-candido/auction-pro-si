# Open Review Findings

This is a compact register of triaged review findings. Remediation Sprint 2 has
no remaining P0/P1 blockers; deferred and non-blocking items are routed to the
hardening queue. The old hardening task files are not included in this extraction; write bounded tasks when their triggers are reached. It is not a copy of a critique and is not a startup read.

| ID | Critique priority | Project priority/status | Evidence/task | Revisit trigger |
| --- | --- | --- | --- | --- |
| LIVE-1 | Untriaged | Open; needs review | The [broadcast worker](../../apps/api/src/broadcast-worker.ts) sends `event_type`, while [bidder](../../apps/bidder-web/src/index.ts) and staff hint validators require `type`. Worker-produced hints therefore fail those checks. Socket open also selects slower polling; source inspection found the client constructors only in tests and definitions. Runtime impact depends on actual wiring. | Address the mismatch in the SSE replacement and test the committed-event-to-client contract and actual browser wiring; repair the legacy path only if migration needs it. |
| C4 | P0 | Deferred hardening | The legacy Lambda close worker has no in-process deadline; its former 60-second timeout and database rollback/idempotency limited the impact. The container worker timeout and shutdown behavior require review. | Deferred hardening, before scaling beyond pilot envelope |
| C5 | P1 | Deferred hardening | The non-locking upload-intent race can leave an unusable intent but does not grant access or alter registration eligibility. | Deferred hardening, before scaling proof uploads |
| D2, D3, E3, E4, F4 | P1/P2 | Deferred hardening | Audit redaction precision, JWKS-failure observability, email-row latency, request-log cardinality, and dashboard dead-state cleanup are non-blocking improvements. | Deferred hardening, after pilot blockers are closed |
| A1-A5, A8, A9 | Architecture | Deferred hardening | The duplication and router-size observations are substantially accurate, but the v2 proposal is a cross-cutting refactor, not demonstrated pilot-blocking correctness work. | Deferred hardening, when a concrete trigger occurs |
| A6, A7, G1, G2, G4, H1, H2, H4, H6 | P2 | Deferred hardening | Placeholder/dead packages, unsafe casts, non-null assertion, UUID consistency, and naming/log cleanup are maintainability work. | Deferred hardening, opportunistically and separately |
| F5 | Product | Deferred decision | Public auction list deliberately filters to `published`; whether live auctions belong in that catalogue is a product/UX decision, not a correctness defect. | Deferred hardening, before bidder catalogue UX expansion |

Triaged but not open: B1, B2, B3, F1, C1, C2, C3, D1, D4, E1, E2, F2, and H5 are resolved. C1 now uses
a conditional terms-acceptance update, so only the request that changes the
registration can insert the audit event. C2 now verifies
the S3 object between short, committed database phases and locks the upload
intent only while finalizing it. Staff lot and
deposit-review inputs accept validated decimal strings, the database parameters
use explicit `numeric` casts, and readiness and audit values preserve
`numeric::text` strings. B4 is rejected. Proof files are capped at 10 MiB, far
below JavaScript's exact-integer limit, so returning byte counts as numbers is
safe for the supported contract. C6 is rejected because authorization is
checked at request start and the proposed membership lock would unnecessarily
serialize normal requests. D5 and D6 are rejected: RS256 signature validation
does not depend on `typ`, and Zod already validates both datetime inputs. The
F3 is rejected: `closing` is a documented auction state and is set by
`close_lot`; G3 is rejected because `safeText` validates the email payload
values before use.
The email worker now claims at most five rows at a time and stops claiming when
its remaining Lambda time reaches a ten-second safety buffer, making unfinished
work available to the next invocation rather than stranding a large batch.
All staff CSV exports now fetch at most 10,001 rows, return at most 10,000, and
mark the response and audit metadata when the result was truncated.
Bidder profile addresses now use strict, bounded named fields, rejecting
unknown keys, nesting, oversized fields, and invalid two-letter country values.
Close telemetry and staff terminology now accurately describe overdue `open`
lots, while preserving the two-minute threshold and close-worker behavior.
