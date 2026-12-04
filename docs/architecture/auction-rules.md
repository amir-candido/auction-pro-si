# Auction rules

The accepted [first-release product spec](../../specs/001-first-release/spec.md) and
[product decisions](decisions.md) define auction outcomes, eligibility, schedules, bidding,
closing, invoicing and settlement. They describe requirements, not verified implementation.

A bidder may participate only when their current account, registration, accepted terms, proof,
deposit and other applicable requirements permit it. A bid must satisfy the current opening or
next required amount and the bidder's applicable winning-lot limit. A bidder cannot acquire two
counted leading positions for the same lot through a self-raise. Preserve accepted bid history and
protect other bidders' private identity.

A bid decision uses current state and the effective deadline after decision locks are acquired.
A bid decided at or after the deadline is rejected. A committed request identity and original
result are retained for safe authorized retries; changing the request conflicts and retrying must
not repeat its effects. An uncertain outcome remains unknown until safely resolved.

The auctioneer chooses individual or shared soft close before bidding opens. A qualifying bid can
extend the relevant lot or shared group according to the configured window, duration and optional
cap, subject to the calculated-deadline rule in the product spec. A due lot with an accepted bid
becomes sold; a due lot without one becomes passed. Withdrawal,
postponement and other staff actions require their specified permissions, reasons and audit.

Accepted state, winning counts and required audit and outbox effects belong in the relevant
transaction. Email delivery happens outside that transaction. The detailed lock protocol, rules for
exceptional actions and complete permissions remain open. See the [bid](bid-transaction.md),
[closing](lot-closing.md) contracts.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.
