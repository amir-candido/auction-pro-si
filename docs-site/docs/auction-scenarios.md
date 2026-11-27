---
sidebar_position: 8.5
---

# Work through auction decisions

**Outcome:** reason about amounts, limits and time without mistaking an illustrative scenario for a test result. Read [the auction journey](./auction-journey.md) first.

Suppose the clock's current bid is 100 fictional units and the applicable next required amount is 110. Maya offers 105: the authoritative decision must reject an amount below the required amount. Her offer of 110 may still be rejected for another reason, such as readiness or the deadline. The actual increment schedule and rounding are configuration and contract questions; this example does not establish a universal increment.

Suppose Maya is already leading the table and her limit is one winning lot. A concurrent offer on the clock must not let her become leader on both through a race. A lock on each individual lot alone is insufficient to coordinate her shared registration across lots. The bid contract describes coordination; its detailed shared lock protocol and verification remain open. Review `docs/architecture/bid-transaction.md` and `packages/db/tests/place-bid-function.test.js` before asserting a particular implementation handles every interleaving.

For time, imagine the clock's effective close is 12:00:00. **Agreed direction:** a decision at that instant is late. A qualifying accepted bid before the deadline can extend it according to the configured soft-close rules, calculated from decision time. An extension affects the applicable deadline for later decisions. The active feature plans correction and verification of timing and coordination; these examples are not proof the present implementation satisfies the agreed rule.

Once a deadline has passed, a stored open lot may be displayed as finalizing while the worker has not yet persisted sold or passed. A delayed worker must not make late bidding valid. The auction may be closing while other eligible lots still accept bids before their own deadlines; closed follows final outcomes for all active lots. Review status transitions and concurrency remain open.

**Check:** does a sufficient amount guarantee acceptance? No: amount, identity, registration, readiness, limits and time all matter. **Does finalizing mean sold?** No: it is a derived waiting state, not a persisted outcome.

Checked against `docs/architecture/auction-rules.md`, `docs/architecture/bid-transaction.md` and `specs/001-tenant-free-transition/spec.md` on 2026-11-17. These fictional values are explanatory, not evidence or fixtures.
