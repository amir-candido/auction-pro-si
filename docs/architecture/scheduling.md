# Scheduling

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

#### Staggered schedules and soft close

**Superseded direction:** On 2026-12-08 the owner selected one auction-wide closing time and
auction-wide soft-close extensions, replacing staggered and individual deadlines. The historical
review below has not yet been reconciled into a new transaction and scheduling contract. See the
[lot direction and reconciliation](../../issues/story-002-prepare-and-publish-an-auction/02-lot-slice-proposal.md).

The owner confirmed the issue #8 schedule design review. Its rules describe agreed product
behavior, not verified implementation or release acceptance. Staff order lots and generate
staggered deadlines from a starting deadline and a positive interval. The start applies to the
first lot or shared-close group; add one elapsed interval for each subsequent lot or group.
Show each lot's deadline before publication and to bidders afterward.

In individual mode each lot has its own deadline and extension count. In shared mode each
group has one deadline and count; a qualifying extension affects all open lots in that group,
not other groups. Extensions can make groups overlap or finish in a different order. Generate
shared groups from a positive whole number of consecutive ordered lots; any remaining lots
form a smaller final group. Before bidding opens, staff may adjust individual deadlines and
group assignments, including giving different lots or groups the same deadline. A lot moved to
a group takes its deadline. Review and confirm changes before regeneration replaces existing
deadlines or assignments, including manual edits; reject a stale preview and require a new review.

Every lot deadline must be later than bidding start. Before postponing the start to or beyond a
deadline, staff must first adjust the affected schedule. A lot added after publication needs a
valid deadline and, in shared mode, exactly one group before bidders can see it. Published
pre-opening schedule edits show updated deadlines and a visible change notice to bidders and
are audited; email requirements remain for notification design.

The review records closing mode, trigger window, extension duration and optional cap as fixed
before bidding opens. The window and duration are positive, with duration at least the window;
a configured cap is a positive whole number, and an omitted cap means unlimited extensions.
For an accepted bid decided at or after the trigger-window start and before the effective
deadline, the candidate deadline is decision time plus duration. If the cap permits and the
candidate is later, advance the lot or group's deadline and increment its count once; if equal,
change neither. At the cap, valid bids before the deadline remain possible without extension.
An accepted self-raise or immediately outbid maximum can qualify; a rejected bid never extends.

After opening, staff may postpone an unexpired open lot or group with a reason, attribution and
audit; show bidders the reason and revised deadline promptly. Ordinary postponement neither
consumes nor resets the extension count. Ordinary edits cannot shorten deadlines, reopen expired
lots or move lots between shared groups. Withdrawing a lot does not change its group's deadline
or extension count. Exceptional interventions remain to be specified.

Each auction has a named time zone for entry and display; store and compare deadlines as
unambiguous instants. Staff resolve ambiguous local times before applying a schedule and choose
a valid alternative for nonexistent local times. Generated intervals use elapsed time across
clock changes. Staff may edit the auction time zone after publication; changes are attributed
and audited.

Capture bid decision time after decision locks and fresh state checks. A decision at or after
the effective deadline is rejected; a decision before it can commit later and must be observed
by closing. Workers recheck the current deadline under the relevant lock; selection is advisory.
The concrete group and deadline representation, stale-preview comparison and transaction boundary,
time precision, audit and refresh effects, privileges and complete lock graph remain for review.

Verify the implementation with synthetic data and independent PostgreSQL sessions: bid and close
in both orders around a deadline; competing bids, postponement, withdrawal and close; shared-group
counts, caps and rollback; exact deadline and trigger boundaries; stale previews, schedule edits,
time-zone transitions, lot visibility, notices and audit. The review ran no PostgreSQL, worker,
concurrency or capacity checks. Worker progress and capacity targets remain open.


