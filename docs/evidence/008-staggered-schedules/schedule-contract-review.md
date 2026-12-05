# Schedule contract review - issue #8

The owner confirmed this review; issue #8 was closed as a completed design review. This review uses
synthetic examples and the accepted [spec](../../../specs/001-first-release/spec.md),
[schedule decisions](../../architecture/decisions.md#staggered-scheduling-and-shared-closing),
[bid contract](../../architecture/bid-transaction.md) and
[closing contract](../../architecture/lot-closing.md). It is a design review, not implemented or
verified behavior. [Issue #9](https://github.com/amir-candido/auction-pro-si/issues/9) owns the
concrete schema, interface and lock-graph review.

## Accepted behavior

- Staff order lots and generate staggered deadlines from a start and interval; they can adjust
  individual deadlines or group assignments before bidding opens. Show each lot's deadline before
  publication and to bidders afterward. Details of generation and editing need review.
- In individual mode each lot has its own deadline and extension count. In shared mode each group
  has a deadline and count; an applicable extension affects all open lots in that group, not other groups.
  Groups can overlap or finish in a different order after extensions.
- Fix closing mode, trigger window, extension duration and optional cap before bidding opens;
  duration is at least the window. At the cap, otherwise valid bids before the deadline remain
  possible without extension. An accepted self-raise or immediately outbid maximum can qualify;
  a rejection never extends.
- After opening, owners or managers may postpone an open lot or group, with reason, attribution,
  audit and prompt bidder visibility. Ordinary edits cannot shorten deadlines, reopen expired lots,
  or move lots between shared groups. Exceptional interventions are a separate discovery area.
- Capture bid decision time after decision locks and fresh reads. A decision at or after the
  effective deadline is rejected; a decision before it can commit later and must be observed by
  closing. Workers recheck current deadlines under the relevant lock; candidate selection is not a
  reservation. The detailed graph, privileges and worker capacity are not approved or verified.

## Synthetic examples and unresolved choices

- **Individual:** Lots A and B start with deadlines 10:00 and 10:05. With a two-minute window
  and duration, an accepted bid on A decided at 9:59 changes A's deadline to 10:01 if the cap
  permits. B keeps its deadline. At exactly 9:58 the candidate equals 10:00, so neither A's
  deadline nor extension count changes.
- **Shared:** Group G1 contains A and B with a 10:00 deadline; G2 contains C with 10:03. An
  accepted bid on A can extend the common deadline of open lots in G1, leaving G2 unchanged. A
  sufficient extension may put G1 after G2. Withdrawn or finalized lots do not reopen.
- **Postponement:** A manager may move an unexpired open group's deadline later with a reason and
  audit; its existing extension count is neither consumed nor reset.
- **Generation:** Six ordered lots, with two per group, yield three consecutive groups. Staff can
  adjust assignments before bidding opens. A regenerated schedule shows deadline and group changes
  for review and confirmation before replacing existing values, including manual edits. Seven lots
  at three per group produce groups of three, three and one. The generated interval is positive;
  the starting deadline is for the first lot/group and each subsequent deadline adds one interval.
  Pre-opening manual edits may give distinct lots or groups matching deadlines. Stale previews
  require a fresh review; published pre-opening edits show a notice and updated deadlines and are
  audited.
- **Time zone:** Schedule entry and display use the auction's named time zone; comparison uses
  unambiguous instants. Staff must resolve ambiguous daylight-saving local times before applying,
  choose a valid alternative for nonexistent local times, and generate intervals using elapsed time.
- **Start:** Every lot deadline is later than bidding start. A proposed pre-opening start
  postponement that reaches or passes a deadline requires adjusting that schedule first.
- **Added or moved lots:** A lot added after publication receives a valid deadline and, in shared
  mode, exactly one group before bidder visibility. A pre-opening move takes the destination
  group's deadline.

## Owner decisions

The owner chose decision time plus duration, an inclusive trigger-window start and preservation of
the extension count on ordinary postponement. They resolved the equality case: if the calculated
deadline equals the current deadline, neither deadline nor count changes. The spec and decision
record have been updated. These product rules have not been implemented or verified in PostgreSQL.

The owner also chose shared-group generation by a specified number of consecutive lots, with
pre-opening manual adjustments, and review and confirmation before a regenerated schedule replaces
deadlines or assignments. They chose a smaller final group for remaining lots and a generated
interval greater than zero. These decisions are recorded in the spec and decision record.
The owner also allowed matching deadlines through pre-opening manual edits and chose an auction
time zone with explicit resolution of ambiguous daylight-saving times. They chose rejection of
nonexistent local times, elapsed generated intervals across clock changes and deadlines later than
bidding start, including after pre-opening start postponement.
They also chose a valid deadline and exactly one shared group before bidder visibility for lots
added after publication; a lot moved before opening takes its destination group's deadline.
They chose positive whole-number group sizes and configured extension caps, with an omitted cap
meaning unlimited; a time zone fixed on publication; rejection of stale regeneration previews;
bidder-visible postponement reasons; and no change to a shared group's deadline or count when one
lot is withdrawn. These decisions are in the spec and decision record.
They also chose positive trigger windows and extension durations, the first deadline and interval
generation rule, and a visible notice and audit for published pre-opening schedule edits. Email
requirements for those changes remain open for notification design.

## Proposed synthetic transaction scenarios

Use real disposable PostgreSQL and independent sessions once a reviewed implementation exists;
these are proposed scenarios, not tests already run or newly agreed seams.

1. Force bid and close in both lock orders around a deadline, including a bid decided before the
   deadline that commits after it; verify close sees the committed result and any extension.
2. Force a qualifying bid, postponement and close in competing orders; each decision rereads the
   current deadline, and an expired lot/group cannot be reopened by ordinary postponement.
3. Race accepted bids in one group and in different overlapping groups; verify one shared count
   per group, independent deadlines, cap behavior and no extension for rejected or rolled-back bids.
4. Withdraw an open lot while another lot in its group receives an accepted bid; verify terminal
   state, shared deadline and winning counts remain consistent. Retry close without duplicate effects.
5. Cover exact deadline and trigger-window boundaries, self-raises, immediately outbid bids, cap
   exhaustion and permitted or denied pre-opening edits once the remaining rules are decided.
6. Verify stale regeneration previews cannot overwrite an intervening edit; cover positive settings,
   partial final groups, matching manually edited deadlines, valid and invalid daylight-saving
   times, elapsed intervals, lot visibility and audit/change notices. Test a start postponement
   against each affected deadline.

## Follow-up for issue #9 and related reviews

- Review the group/lot deadline representation, predicates, current access and locks together;
  the candidate schema and auction-row direction are not an approved complete lock graph.
- Decide the concrete stale-preview comparison and transaction boundary without trusting a
  client-supplied authorization or stale state. Confirm how audit and refresh effects commit.
- Review precision and database time representation against the agreed boundary semantics, and
  force the proposed bid/close/postponement/withdrawal interleavings using independent sessions.
- Notification issue #14 should determine which schedule changes require email. Exceptional
  intervention issue #15 owns changes outside ordinary editing, including a published time-zone
  change. Capacity targets and proof of worker progress remain unresolved.

No PostgreSQL, worker, concurrency or capacity checks have run for this review. Preserve the
proposed worker selection and lock-graph limitations from the [#4 combined review](../004-bid-replay-and-close-selection/combined-review-2026-12-03.md).
