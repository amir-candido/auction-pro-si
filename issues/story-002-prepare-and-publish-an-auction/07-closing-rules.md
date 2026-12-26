# Shared-auction closing rules: first slice

This first slice copies the existing soft-close trigger window, duration and
optional cap into new auctions, allow staff to review and override them, and explain the shared
auction deadline. Later settings changes must not alter saved auctions. The accepted calculation
is decision time plus duration, advancing only when later; duration is at least the window.

The current API treats the closing time as display data; bidding and closing are not implemented.
Do not describe stored settings as enforced rules. Hard close, independent and linked units,
and staggering require implementation and verification before they can be offered as operational
capabilities. The only accepted extension calculation is decision time plus duration.

Relevant inputs: [auction API](../../apps/api/src/auctions/README.md),
[scheduling](../../docs/architecture/scheduling.md), [bidding and closing](../../docs/architecture/bidding-and-closing.md),
and [first-release specification](../../specs/001-first-release/spec.md).

The owner confirmed these verification seams on 2026-12-22:

- Staff editor: copying defaults, editing and saving, validation and existing-auction behavior.
- Authenticated API: request validation, persisted values and response projection.
- PostgreSQL: current staff authorization, constraints, audit and migration behavior.

Bid and close concurrency tests belong to their respective engine implementations; these seams
cannot establish that the future engine enforces the settings. Red/green results and verification
limitations are recorded in the linked evidence.

| Rule | Authority / invariant | API | Staff UI | Verification |
| --- | --- | --- | --- | --- |
| Configuration | Database stores a positive window and duration together, duration at least window, and a positive optional cap; all can be unset. | Parses strings and rejects invalid combinations. | Copies settings to new forms and offers edits and a summary; saved auctions retain their values. | Editor and authenticated API tests, database constraint check. |
| Access and history | Current staff access and auction version are checked under the existing transaction; rule changes record old and new values in audit. | Authenticated staff only; maps denial and conflicts. | Shows errors and preserves conflict handling. | API denial, persistence and audit checks; migration privilege check. |
| Opening lock | Once a published auction's start is reached, ordinary saves cannot change its rules or move its start. | Maps the database conflict to 409. | Disables those controls after the displayed start. | API tests for both changes. |
| Bid and close decisions | Not implemented by this slice. | No public rule projection is added. | Identifies the settings as not yet enforced. | Engine, bidder display and concurrency verification remain future work. |

Evidence: [local verification](../../docs/evidence/auction-soft-close-settings/local-verification.md).

The subsequent form slice restores the current business closing defaults on request. Staff
confirm before their form values are replaced; a failed settings read retains the current edits.
The replacement is persisted only when staff save the auction. See the
[reset verification](../../docs/evidence/auction-closing-default-reset/local-verification.md).
