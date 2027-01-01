# Scheduling

Part of the [architecture overview](../Architecture.md).

#### Closing schedules and soft close

**Accepted closing direction, 2026-12-28:** Staff choose hard or soft close and either a whole-auction deadline or independent lot deadlines. All lots start with the same auction closing time. In independent-lot scope, a later soft-close extension changes only the affected lot. In whole-auction scope, all open lots share the deadline and extension count. This direction is not verified implementation or release acceptance.

Soft close and whole-auction scope remain the recommended initial defaults. Staff may choose hard or soft close as the business default. The chosen type and applicable business defaults are copied into new auctions; later changes do not alter saved auctions. Staff may edit closing settings before bidding opens and reset them to current defaults with confirmation. Hard-close bids do not extend a deadline.

For soft close, the trigger window and duration are positive, and duration is at least the window. An optional cap is a positive whole number; an omitted cap means unlimited extensions. For an accepted bid decided at or after the window start and before the effective deadline, the candidate deadline is decision time plus duration. If the cap permits and the candidate is later, advance the applicable deadline and increment its count once; if equal, change neither. At the cap, valid bids before the deadline remain possible without extension. An accepted self-raise or immediately outbid maximum can qualify; a rejected bid or idempotent replay never extends. Show bidders the applicable rules and current effective deadline.

The scheduled closing time must be later than bidding start. Before postponing the start to or beyond a deadline, staff must first adjust the affected schedule. Published pre-opening schedule edits show updated deadlines and a visible change notice to bidders and are audited; email requirements remain for notification design.

Closing behavior, scope, trigger window, duration and optional cap are fixed when bidding opens.

Each auction has a named time zone for entry and display; store and compare deadlines as unambiguous instants. Staff resolve ambiguous local times before applying a schedule and choose a valid alternative for nonexistent local times. Staff may edit the auction time zone after publication; changes are attributed and audited.

#### Closing experience

**Accepted direction, 2026-12-29:** The following describes the intended staff and bidder experience. It does not establish that closing or bidding is implemented or verified.

In the auction editor, place the closing date and time and the named time zone together with the closing rules. Explain that all lots begin with that closing time. Present hard and soft close first; for soft close, offer whole-auction or individual-lot extensions with plain-language explanations. For hard close, hide the extension controls and deadline-scope choice and explain that bids do not extend closing. The saved representation remains subject to the reviewed data contract.

For soft close, show the trigger window, extension duration and unlimited or limited extensions. Accept convenient minutes and seconds while preserving the precision supported by the saved rules. A live example uses the entered values to show the resulting deadline and whether it applies to all open lots or only the lot receiving the bid. When inputs are incomplete or invalid, prompt staff to complete or correct them instead of showing an example. Show field-specific validation, retain edits on errors, and explain that duration must be at least the window and any limit must be a positive whole number.

When a local time is ambiguous, offer both occurrences with their offsets; require a valid alternative for a nonexistent time. Before bidding opens, staff may edit the rules. Once bidding opens, show them as readable values and explain that they are fixed, alongside the original configuration and current effective deadline. Confirm a reset to business defaults, identify the rules to be replaced and explain that the reset is saved only when the auction is saved. Before saving a published pre-opening schedule change, show the old and new closing times and explain the bidder-facing notice. Display the saved change and its time zone to bidders.

On the auction page, show the applicable closing time, time zone and a concise explanation of hard close or the effect of soft-close extensions. In independent-lot scope, explain that lots may acquire different deadlines and direct bidders to each lot's current time. Provide the exact window, duration and limit in a closing-rules disclosure. Each lot card and detail view shows its current applicable deadline; place the deadline near bid and confirmation controls. Show the absolute time and zone even when a countdown is available, encourage early bidding, and do not promise acceptance based on the browser clock.

When a deadline changes, refresh the authoritative HTTP snapshot after an SSE hint and announce the new time accessibly, identifying whether it applies to the auction or the lot. After the deadline, show finalizing and disable bidding until the committed outcome is available; then show the applicable outcome. Staff see lot status and effective deadline, with overdue finalizing work distinguished from ordinary processing and showing waiting time and the last recorded worker failure when available. Operational alert thresholds remain open.

Use explicit labels, keyboard-operable controls, visible focus and readable status text alongside color. Keep live announcements restrained. Verify the staff configuration and reset, published-change notice, bidder deadlines and extension announcements, finalizing and outcomes, accessibility, and freshness behavior as their respective slices are implemented.

Capture bid decision time after decision locks and fresh state checks. A decision at or after the effective deadline is rejected; a decision before it can commit later and must be observed by closing. Workers recheck the current deadline under the relevant lock; selection is advisory. Store the effective deadline and extension count once for the auction-wide scope or each lot, as applicable. Preserve the governing deadline on terminal lots. Serialize relevant decisions on the auction boundary and use the [bid and close contract](bidding-and-closing.md) for identity, fresh reads, transaction effects, retries, privileges and required audit and refresh effects. Verify the actual schema, full lock graph, permissions and time precision before enabling behavior.

Verify with synthetic data and independent PostgreSQL sessions: bid and close in both orders around a deadline; competing bids, withdrawal and close; counts, caps and rollback; exact deadline and trigger boundaries; time-zone transitions, lot visibility, notices and audit. The review ran no PostgreSQL, worker, concurrency or capacity checks. Measure worker progress against agreed operator capacity targets.
