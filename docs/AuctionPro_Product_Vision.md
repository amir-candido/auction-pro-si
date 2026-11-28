# AuctionPro Product Vision

AuctionPro helps auction businesses run timed online auctions with clear operational control. It
brings auction preparation, bidder readiness, bidding, staff decisions and auction outcomes into
one dependable workflow.

The product's central question is:

> Can this bidder safely and correctly participate in this auction right now?

A bidding page alone cannot answer that question. Staff need to understand registration, accepted
terms, deposit review, approval, restrictions and winning-lot limits alongside the state of the
auction and its lots. Bidders need to understand what they can do and what needs attention.

## Who it serves

- **Auction business owners** need confidence that their auctions are controlled, their staff can
  operate effectively and important decisions can be explained.
- **Auction managers** prepare catalogues, run auctions, monitor activity and resolve exceptions.
- **Registration and finance staff** review proof of payment, record deposit decisions and manage
  bidder eligibility within their permissions.
- **Bidders** need a clear path from registration to bidding, understandable restrictions and
  reliable information about bids and outcomes.
- **The AuctionPro provider** operates and supports each installation with controlled access and
  an auditable record of consequential actions.

## The product promise

AuctionPro aims to give an auction business its own branded place to run timed online auctions and
give staff a clear view of what needs attention before, during and after a sale. The experience
should make the following questions easy to answer:

- Who is registered and ready to bid, and who needs staff action?
- Why is a bidder restricted, and what can be done next?
- What is happening to each lot, and which lots need attention?
- What decisions and auction events occurred, and who or what caused them?
- Are operational failures visible so that staff or the provider can respond?

For bidders, the product should clearly communicate readiness, the next required bid, bid results
and lot outcomes. When a bid cannot safely be accepted, the reason should be understandable.

## Operating model

Each client has a separate provider-operated installation and database for its own staff, bidders,
auctions and data. Each installation serves one auction business without a tenant model. Staff and
bidder authorization, private data protection and auditability remain essential. Provider access to
client data must be controlled and auditable.

The architecture direction and its outstanding decisions are recorded in [Architecture.md](Architecture.md). This vision does not
approve infrastructure, establish service guarantees or imply readiness for real client data.

## Product principles

1. **Correctness before convenience.** Bids, eligibility and final outcomes must be determined
   consistently and transactionally. A convenient interface must not override auction rules.
2. **Clarity over guesswork.** Explain important states, restrictions and next actions to the people
   who need them.
3. **Staff control with useful automation.** Automate enforcement and routine work while keeping
   consequential staff decisions visible and accountable.
4. **A reliable record.** Preserve the history needed to understand bids, decisions, outcomes and
   support actions. Protect private documents and personal information.
5. **Visible, recoverable failures.** Delays and failures in closing, notifications or other
   operational paths should be apparent and actionable; they must not silently corrupt auction
   outcomes.
6. **A focused core.** Make auction preparation, bidder readiness, timed bidding and staff oversight
   dependable before expanding into adjacent workflows.

Use these principles to assess proposals against auctioneer efficiency, bidder confidence,
operational resilience and the ability to resolve disputes. A proposal should identify a user
outcome and observable acceptance criteria; the vision alone does not authorize a feature.

## Boundaries and success

AuctionPro is auction management software for an individual auction business, not a shared public
marketplace. The present focus is timed online auctions and the operational workflows that make
them trustworthy. First release requires invoicing, payment collection, seller settlement and
staggered scheduling alongside recorded lot outcomes and operational oversight. Their detailed
workflows remain to be specified and reviewed; the payment collection method is undecided, and
automatic payment capture is excluded. Other post-sale and back-office capabilities require a
separate scope decision. The product scope and high-risk review rules are maintained in
[AGENTS.md](../AGENTS.md).

Success means a real auctioneer can prepare and run a controlled auction: eligible bidders can bid,
ineligible bids are rejected clearly, limits and close times are enforced, outcomes and important
decisions are traceable, and staff can recognize and address operational problems. That outcome
requires verified user journeys and operational readiness, not just a long list of features.

This document describes intended product outcomes, not a claim that they are implemented or
verified. [Active feature](../specs/001-tenant-free-transition/spec.md) identifies the active task, risks and verification
state; the canonical auction and transaction specifications own detailed behavior.

The [architecture](Architecture.md) records technical decisions, specifications and open design questions.
