# Scheduling

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

#### Staggered schedules and soft close

**Accepted direction, 2026-12-26:** An auctioneer chooses hard or soft close and either one
auction-wide deadline or independent closing units. A unit is a single lot or a linked group;
individual lots and groups may coexist. All open lots in a unit share one deadline and extension
count. Whole-auction scope is one unit. Hard-close bids never extend a deadline. The recommended
initial defaults are soft close and whole-auction scope; business defaults are copied into new
auctions and later changes do not alter saved auctions. Staff can edit them before bidding opens
and reset to current defaults with confirmation. Dates and units belong to each auction. The
accepted direction is not verified implementation or release acceptance.

Independent units may start with the same deadline or be staggered. Staff order lots and generate
staggered deadlines from a starting deadline and a positive interval. The start applies to the
first unit; add one elapsed interval for each subsequent unit. Whole-auction scope has one
deadline and no stagger controls. Show each lot's deadline and linked membership to bidders.

An extension affects its own unit, not another. Extensions can make units overlap or finish in
a different order; subsequent deadlines do not cascade. Generate
shared groups from a positive whole number of consecutive ordered lots; any remaining lots
form a smaller final group. Before bidding opens, staff may adjust individual deadlines and
group assignments, including giving different lots or groups the same deadline. A lot moved to
a group takes its deadline. Staff may link nonconsecutive lots. Review and confirm changes before regeneration replaces existing
deadlines or assignments, including manual edits; reject a stale preview and require a new review.

Every lot deadline must be later than bidding start. Before postponing the start to or beyond a
deadline, staff must first adjust the affected schedule. A lot added after publication needs a
valid open unit and future deadline before bidders can see it, including after bidding opens. Published
pre-opening schedule edits show updated deadlines and a visible change notice to bidders and
are audited; email requirements remain for notification design.

Closing behavior, scope, trigger window, extension duration and optional cap are fixed when
bidding opens. For soft close the window and duration are positive, with duration at least the window;
a configured cap is a positive whole number, and an omitted cap means unlimited extensions.
For an accepted bid decided at or after the trigger-window start and before the effective
deadline, the candidate deadline is decision time plus duration. If the cap permits and the
candidate is later, advance the unit's deadline and increment its count once; if equal,
change neither. At the cap, valid bids before the deadline remain possible without extension.
An accepted self-raise or immediately outbid maximum can qualify; a rejected bid or idempotent
replay never extends. Adding duration to the existing deadline and cascading schedules are not
offered. Display the actual rules and effective deadlines to bidders.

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
Store the effective deadline and extension count once per unit, including single-lot and
auction-wide units. Preserve the governing deadline on terminal lots. Serialize relevant decisions
on the auction boundary and use the [bid and close contract](bidding-and-closing.md) for identity,
fresh reads, transaction effects, retries, privileges and required audit and refresh effects.
Verify the actual schema, full lock graph, permissions and time precision before enabling behavior.

Verify the implementation with synthetic data and independent PostgreSQL sessions: bid and close
in both orders around a deadline; competing bids, postponement, withdrawal and close; shared-group
counts, caps and rollback; exact deadline and trigger boundaries; stale previews, schedule edits,
time-zone transitions, lot visibility, notices and audit. The review ran no PostgreSQL, worker,
concurrency or capacity checks. Measure worker progress against agreed operator capacity targets.


