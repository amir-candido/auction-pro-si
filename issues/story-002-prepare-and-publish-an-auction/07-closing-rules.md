# Shared-auction closing rules: first slice

This first slice copies the existing soft-close trigger window, duration and
optional cap into new auctions, allow staff to review and override them, and explain the shared
auction deadline. Later settings changes must not alter saved auctions. The accepted calculation
is decision time plus duration, advancing only when later; duration is at least the window.

The current API treats the closing time as display data; bidding and closing are not implemented.
Do not describe stored settings as enforced rules. Hard close and independent-lot deadlines require implementation and verification before they can be offered as operational capabilities. The only accepted extension calculation is decision time plus duration.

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
| Bid and close decisions | Not implemented by this slice. | No public rule projection is added. | Presents the closing settings. | Engine, bidder display and concurrency verification remain future work. |

Evidence: [local verification](../../docs/evidence/auction-soft-close-settings/local-verification.md).

The subsequent form slice restores the current business closing defaults on request. Staff
confirm before their form values are replaced; a failed settings read retains the current edits.
The replacement is persisted only when staff save the auction. See the
[reset verification](../../docs/evidence/auction-closing-default-reset/local-verification.md).

## Next slice: explicit closing configuration

Review the saved data contract for hard or soft close and, for soft close, whole-auction or
individual-lot scope before implementation. The current nullable settings do not establish a
closing mode; preserve existing values rather than interpreting an unset configuration as hard
close. For an already-open published auction with unspecified rules, ordinary rule changes
are locked. Agree how to resolve that state before using its configuration operationally;
do not bypass the opening lock.

The owner agreed that staff can select hard or soft close as the business default, inherited by
new auctions; later changes leave saved auctions unchanged. Soft close and whole-auction scope
remain the recommended initial defaults. A confirmed reset uses current business defaults and
remains unsaved until the auction is saved. Switching to hard close retains entered soft-close
values while the form remains open, so switching back restores them; saving hard close stores
no active extension values or scope. These are accepted outcomes, not verified implementation.

The slice covers business settings and the staff editor, authenticated API, database constraints,
audit, opening lock and migration, using the agreed verification seams above. Enforcement, bidder
deadlines and closing remain separate work.

The configuration slice is implemented and locally verified on the working tree. See the
[verification record](../../docs/evidence/closing-configuration/local-verification.md) for the
red/green observations, checks and limitations. Publication with incomplete soft-close settings
remains possible in the existing configuration-only workflow; review publication requirements
before enabling operational bidding or closing.

### Data contract for implementation review

- Settings expose `defaultClosingType` as `hard` or `soft`, initially `soft`. The existing
  soft-close defaults remain available when the business selects hard close. Selecting soft close
  for a new auction starts with whole-auction scope and copies the existing soft-close defaults.
- Staff auction responses expose `closingType` (`hard`, `soft` or null) and `closingScope`
  (`auction`, `lot` or null), along with the existing nullable soft-close fields. Null type
  represents an unspecified existing or incomplete draft, not hard close. Existing rows retain
  their values on upgrade and are not assigned a choice by inference.
- A hard-close save has null scope and null soft-close fields. A soft-close save has `auction`
  or `lot` scope; the window and duration are either both unset for an incomplete draft or both
  positive whole-second strings, duration at least window, with an optional positive integer cap.
  An unspecified configuration retains the existing nullable values until staff select a type.
  Review publication behavior separately before claiming any configuration is operational.
- A confirmed reset replaces the form's type and applicable values from current settings; a
  failed read preserves edits. It does not save by itself. Before saving hard close, switching
  back to soft restores that form's entered values. Saved hard-close records have no active
  soft-close values or scope.
- Existing clients may omit all new fields to preserve existing values; review incompatible
  writes against a previously saved explicit configuration and coordinate independently deployed
  clients. Keep validation, audit and post-opening lock over the complete rule set.

| Rule | Authority | API and editor | Verification |
| --- | --- | --- | --- |
| Default type | Settings database operation and allowed values. | Active staff can save and read the setting; new forms copy it. | Settings authorization, persistence and form inheritance. |
| Saved configuration | Auction database constraints and staff save transaction. | Parse explicit mode, scope and values; show applicable controls and preserve unsaved edits. | Editor and authenticated API combinations, persistence and error handling. |
| History and opening lock | Current staff authorization, version check, audit and opening lock in the transaction. | Report denied or conflicting saves using existing contract. | Database and API denial, audit, rollback and post-opening tests. |
| Upgrade | Migration preserves existing rows without inventing a choice. | Staff projection represents unspecified values. | Fresh and upgrade migrations, effective privileges, RLS and representative old-client saves. |
| Enforcement and public projection | Not part of this slice. | Do not claim closing or bidding is enforced. | Engine, concurrency, bidder and worker evidence remains future work. |
