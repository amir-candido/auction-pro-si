# Current handoff

Update this short handoff when the immediate objective, next action or blockers change. It is a
navigation aid, not a replacement for the authoritative specifications, issues or transition
ledger. Check the working tree and preserve uncommitted work at the start of a session.

## Current objective

Establish the first-release product spec using the workflow in
[docs/dev-workflow.md](docs/dev-workflow.md), then review a breakdown into GitHub issues. The
product owner approved this workflow and asked to begin the decision inventory and grilling.

## Next action

Continue `grill-me` with the tenant-free transition first, focusing on unresolved product decisions
and conflicts rather than reopening accepted decisions or asking the owner to investigate technical
facts. Ask up to 20 questions per round; a single "yes" accepts all recommendations in the round.
Ask only consequential, unresolved choices requiring the owner's judgment. Do not pad rounds or
seek confirmation of ordinary behavior already implied by the vision or safeguards. Focus on
ordinary workflows and likely states rather than edge cases; the owner
does not want the interview bogged down in unlikely or hypothetical outage scenarios. Then return
to the rest of the first-release journey. Record the owner's answers and
subsequent open decisions here as the interview progresses; do not treat recommendations as approved
decisions. When the interview reaches shared understanding, synthesize a versioned spec with agreed
test seams, then reconcile the ledger and propose a ticket breakdown for review before publishing.

## Decision inventory

- **Agreed scope:** timed online auctions for individual auction businesses, with one
  provider-operated installation and database per client. The first release requires invoicing,
  payment collection, seller settlement and staggered scheduling. Detailed workflows and the
  payment collection method remain open; automatic payment capture is excluded. See the
  [vision](docs/AuctionPro_Product_Vision.md) and [first-release sequencing](docs/Architecture.md#first-release-scope-and-sequencing).
- **Interview decisions:** first-client acceptance, multiple sellers, soft-close configuration,
  staggered shared-close groups, deadline postponement, buyer invoicing, external payments and
  seller settlement eligibility, commission, adjustments, statements, payments and correction history
are recorded in [product and architecture decisions](docs/architecture/decisions.md). Detailed
  workflows, implementation and verification remain open.
- **Agreed auction and access directions:** current permissions and bidder ownership govern access;
  both shared and individual soft close are required; bids use the agreed post-lock decision-time
  rule; committed request identities and results are retained for safe retries. The auction row is
  the agreed shared locking direction; detailed protocol, implementation and verification remain
  open. See the [transition spec](specs/001-tenant-free-transition/spec.md).
- **Open product details:** detailed acceptance scenarios, financial workflows and payment
  handling, staggered schedule management and intervention, and detailed
  staff action and field permissions. The interview may expose additional decisions. An open detail
  is not permission to change an accepted scope or architecture decision.
- **Existing work and defects:** the [transition ledger](specs/001-tenant-free-transition/tasks.md)
  retains active work and evidence, including observed deadline, revocation and closing defects.
  The fixes and transition must not be claimed verified on the strength of proposed designs or TODO
  tests. Map every open item, dependency, acceptance condition and defect after the new spec is
  drafted; do not retire the ledger before the mapping is checked.
- **Sequencing:** complete the tenant-free transition before implementing financial workflows;
  plan staggered scheduling early enough to inform the bid/close protocol and capacity review.

## Constraints and state

Follow [AGENTS.md](AGENTS.md): preserve tenant safeguards until replacements are reviewed,
implemented and tested; use synthetic data; keep deployed AWS verification user-operated by
default. Release acceptance is separate. The product spec, GitHub issue breakdown and ledger mapping
have not yet been completed. The product vision and development workflow were edited in the current
working tree; check their actual status rather than assuming they have been committed.
