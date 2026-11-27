---
sidebar_position: 3
---

# The auction journey

**After this lesson:** you can describe the people and records involved in an auction and explain why an account alone does not authorize a bid. No prior auction knowledge is required.

Imagine a fictional auction house, Cedar Auctions. Its staff prepare an auction with two lots: a clock and a table. Two people, Maya and Lee, want to bid. These names are examples, not real users or test fixtures.

## From preparation to outcome

1. **Prepare:** staff create an auction and its lots. Each lot is an item or group of items offered for bidding.
2. **Discover:** a bidder visits the public catalogue and looks at a lot.
3. **Get ready:** a bidder signs in, registers for the auction and satisfies its applicable terms, approval and deposit requirements. Registration connects a bidder to a particular auction; it is not the same thing as an account.
4. **Bid:** an eligible bidder submits an amount. The system checks the current authoritative state before accepting or rejecting the request.
5. **Close:** once a lot reaches its effective deadline, late bids must be rejected. A worker records its final outcome, such as sold or passed.

These are intended product steps, not a claim that the full browser journey has been demonstrated. The active Spec Kit feature identifies several screens and checks as partly complete or planned.

## Why readiness matters

Suppose Maya has signed in but has not accepted the auction's terms. Her identity tells the system who she is; it does not answer whether she can bid on this auction. The decision also depends on auction-specific registration and applicable readiness rules. The system must check the current state when the bid is decided, rather than treating an earlier screen as lasting permission.

The principal records have distinct purposes:

| Term | Meaning |
| --- | --- |
| Tenant | A client context in the legacy data model; the target has separate installations without tenants. |
| Auction | The sale that groups lots and registrations. |
| Lot | An item or group of items offered in an auction. |
| Bidder profile | A bidder's profile, currently tenant-scoped; distinct from their auction registration. |
| Auction registration | That bidder's association with one auction and its participation state. |
| Effective close | The deadline relevant to a lot, including any applicable extension. |
| Finalizing | A derived display state when an open lot has reached its deadline but its final outcome has not yet been persisted. |

## Check your understanding

**Maya can sign in. Can we conclude she can bid?** No. Identity is only one input; registration and applicable readiness and auction checks still matter.

**A worker has not recorded a final result after the deadline. May Lee bid?** The intended rule rejects a late bid even if the close worker is delayed. Detailed bid and close implementation and verification remain under review; consult the active feature and historical evidence before relying on an implementation claim.

## Trace and go deeper

Checked against the working tree on 2026-11-17. Start with `docs/architecture/auction-rules.md` for domain rules, `docs/architecture/lot-closing.md` for closing and `specs/001-tenant-free-transition/spec.md` for implementation and verification status. `docs-site/LEARNING_MAP.md` identifies further code and tests. The source paths are repository-relative; they are not links in a deployed version of this local guide.
