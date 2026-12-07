# Product and architecture decisions

This document records decisions confirmed during the first-release product-spec and architecture
critique interviews. They are not evidence of implementation, verification or release acceptance.
The versioned product spec synthesizes the product outcomes; detailed designs remain subject to
review.

## First-release database design - 2026-12-06

The owner approved the [first-release database design v0.6](../../issues/drafts/database-schema-design/01-first-release-logical-design.md)
as the direction for incremental implementation. Its physical reviews and verification gates
remain applicable. The proof cutoff edge, the SSE freshness alternative, sale-fact ratification
and the other decisions identified in the proposal remain open. This approval is not evidence of
implemented or verified behavior or release acceptance.

## Registration identity - 2026-12-06

The owner confirmed one stable registration per bidder and auction. When a bidder resubmits,
retain the same registration ID and preserve each resubmission and prior decision against it.
The first protected-read schema must enforce one registration per bidder and auction. The
submission and review workflows will implement the history when those slices are authorized.

## Bid replay access - 2026-12-03

- An active bidder retains access to their own historical bid decision when their auction
  registration is rejected, suspended or otherwise no longer eligible to bid. Permission to
  read that decision is distinct from permission to submit a new bid; account-level revocation
  still denies private access. Replays remain subject to current identity, ownership and other
  applicable access controls.
- An authorized replay read may finish when its protected authorization decision precedes an
  auction-specific access revocation. A read whose authorization snapshot follows the committed
  revocation is denied. The concrete database policy, snapshot boundary, global revocation
  coordination, privileges and lock graph remain subject to review and verification.

These decisions do not establish an implemented or verified protocol.

## Cost review - 2026-12-02

The owner removed the cost-review requirement from the first-release specification. Cost
estimation is not a prerequisite for provisioning; resource identification, cleanup, access and
the separate deployment approval remain required. This decision does not establish a price or
authorize AWS operations. Record actual charges when needed for operational or client agreements.

## Integration hostnames - 2026-12-02

The owner selected the CloudFront-provided hostname for the disconnected bidder frontend tracer
and `api.dreadlocksbycrochet.ca` for the future API on the EC2 server. The former proposed
frontend hostname `auctionpro.dreadlocksbycrochet.ca` is superseded. The first tracer remains
frontend-only; no API or EC2 deployment is authorized by this decision.

The API hostname is a temporary integration direction; its production use is not decided.
Before connecting an API, review HTTPS and trusted certificate issuance and renewal, cross-origin
access, host validation, DNS ownership and least-privilege changes and network controls.
Preserve the existing website and its DNS. The account, region, delivery design and provisioning
remain subject to review, and deployed AWS operations remain user-operated by default.

## Infrastructure as code - 2026-11-30

The owner selected AWS CDK for AuctionPro's version-controlled infrastructure as code. The CDK
language and implementation, bootstrap resources and permissions, stack boundaries, delivery
integration and environment design remain subject to review. This decision does not authorize
implementation, provisioning or deployed AWS operations.

## Frontend tracer hosting - 2026-11-30

The owner decided that the first deployed preview will be hosted on S3 through CloudFront from
the outset. The tracer must identify its deployed version and pass a safe smoke check. Deployment
design and provisioning remain subject to review; this decision does not authorize AWS operations.

## Auction-row locking direction - 2026-11-30

The owner reaffirmed auction-row locking as the accepted direction for coordinating operations
that change an auction's decision state. Such transactions serialize on that auction's row;
transactions for different auctions do not contend on that particular row. This direction favors
a clear correctness boundary while allowing concurrency between auctions.

Decision time remains the database wall clock sampled after the required locks and fresh state
checks. A request received before a deadline can be rejected if its decision occurs at or after
the effective deadline. The direction does not promise request arrival order.

The detailed lock graph, participating writers, replay and revocation coordination, worker
progress and concrete schema remain subject to review. The direction is not evidence of a safe
implementation or sufficient capacity. Agree workload and latency targets and verify correctness
and representative performance before acceptance. If measurements show the direction cannot
meet the agreed targets, present evidence and alternatives for review before changing it.

## Architecture critique interview decisions - 2026-11-30

The owner accepted the following decisions during the critique interview. They are requirements or
initial targets, not evidence of an implemented, reviewed or verified system. The interview ended
before all critique items were resolved; Q131 onward were not answered. Detailed transaction,
financial, security, deployment and live-update designs and release evidence remain open.

### Bid and close behavior

- A committed business rejection and its bidder-facing reason are retained with the request identity.
  An authorized identical retry returns the original decision even if circumstances have changed;
  a new attempt uses a new key. Scope keys to the bidder within the installation: reuse for a
  different lot or amount conflicts. Concurrent identical requests wait for the first decision where
  practical; otherwise report that the outcome is being resolved. Retry rolled-back or uncertain
  requests safely. Reauthorize every replay, including after closing.
- Present the submitted amount, decision time, original decision and accepted bid reference where
  applicable separately from the current authorized lot snapshot. A replay can say an earlier bid was
  accepted while showing the bidder is now outbid or the lot is closed. A bid being processed must
  not be displayed as accepted or rejected before its outcome is known.
- Bidders enter a binding private proxy maximum. The visible price starts at the opening bid and
  increases only as competition requires, within the winner's maximum. Earlier accepted maximums
  have priority on equal maxima. Competing maximums must meet the displayed next required bid; a
  valid maximum can be accepted and immediately outbid. Show that outcome immediately. A bidder
  already at their winning-lot limit cannot place a new competing bid. A leader may raise their own
  maximum by any positive CAD amount; that alone does not raise the visible price.
- For an opening price of $100 and $10 increment: an initial $150 maximum leads at $100; against
  a $150 maximum a $200 maximum leads at $160; against $155 it leads at $165. With a current price
  of $140, increment $10 and leader maximum $155, a $160 challenger leads at $160, while a $150
  challenger loses with the leader at $155. These examples do not replace the still-needed complete
  increment and proxy algorithm. Retain enough history to explain the price and leader; reveal
  maximums only to their bidder and appropriately authorized staff. Public history omits identities
  and maximums. Show opening and increment rules and confirm lot, binding maximum and CAD before
  submission.
- Qualifying accepted bids, including a leader's self-raise or a bid immediately outbid, can
  extend the close when the decision time falls in the configured window and the cap permits,
  subject to the calculated-deadline rule below. Rejections
  do not extend it. Suspending future bidding permission does not silently erase an accepted bid;
  any exception needs a separately specified process. Withdrawal stops proxy bidding and updates
  the affected leading count transactionally. A committed limit increase applies to subsequent
  coordinated decisions.
- At the effective deadline, including a shared group's deadline, stop accepting bids and show
  finalizing until each outcome commits. Closing uses fresh locked state after candidate selection;
  a postponement must be decided while the lot or group is still open. Process due work in a
  predictable order with independent lot commits where compatible with shared-group rules. Overlap
  and retries must not duplicate outcomes. Show overdue work, waiting time and last failure to staff,
  and alert on prolonged finalizing; thresholds and worker design remain open.
- Capture bid decision time from the database wall clock after required locks, not the transaction
  start time. Coordinate bids, closing, withdrawal, postponement, eligibility and limit changes
  through a reviewed lock graph. Test representative contention and the agreed auction-row locking
  direction. A protected mutation already past its authorization decision may finish before
  revocation completes; subsequent private requests are denied. Handle database concurrency aborts
  with bounded safe retry and preserve uncertain outcomes. Required audit commits with the business
  change; email remains outside it.

### Recovery, security and operations

- Design initially for at most 15 minutes of committed data loss and four hours from incident
  detection to technical restoration on a replacement instance. These are test targets, not
  guarantees or client commitments; client review and authorization to resume are separate.
  Confirm feasibility, cost and actual support arrangements before real auctions.
- Require a full replacement-instance restore rehearsal before a real auction, at least annually
  thereafter and after material backup or recovery changes. Record timing, failures and follow-up.
  In a synthetic environment verify configuration, access, roles, RLS, audit and representative
  authorization, bid and close behavior, along with notification reconciliation. Monitor backup and
  WAL health; alert on failure and identify degraded recovery protection.
- The provider communicates confirmed impact and uncertainties to designated client contacts,
  preserves relevant evidence safely where practical, and records the recovery point and suspected
  loss interval. Suspend affected auctions where correctness is uncertain, reconcile bids, outcomes
  and notifications against available evidence, and do not silently recreate missing bids. Where an
  outcome cannot be established, keep the affected lot suspended pending an authorized, audited
  exception process. The client's authorized representative decides whether affected auctions
  resume after reviewing the findings; record that decision and notify bidders of revised schedules
  and required actions. Document primary and backup contacts. Review possible duplicate or missing
  emails before resuming delivery.
- Review and test resource limits and scheduling to protect bidding and PostgreSQL from backup and
  email load. Establish a measured per-installation capacity envelope including concurrent bidders,
  bid rate, auction size, background work, SSE connections and reconnect surges. Assign critical
  alerts to responsible roles, delivery routes and escalation paths and exercise them. Reproduce
  installation infrastructure from reviewed version-controlled definitions, and block incompatible
  partial deployments with a reviewed recovery or forward-fix process.
- Treat shared-account administration as a common control point. Require restricted access, MFA,
  audit and access review; test isolation between installations for application and operational
  access to databases, private documents, secrets and backups. Design and test actual network paths,
  TLS, exposure, request limits, timeouts, abuse monitoring and process credential access. Validate
  trusted hosts and trust forwarding headers only from configured proxies; test spoofing. Do not
  select a business by host. Review effective application, worker, deployment and operator privileges,
  including database functions and direct access. Use transaction-local trusted context and test
  reset on commit and rollback. Closing workers receive only the access their work requires.
- Keep authenticated API responses and SSE out of shared caches. Design and test stream buffering,
  timeouts and reconnect behavior. Review SSE authentication compatible with tab-memory sessions,
  without placing long-lived credentials in URLs. Check per-client service quotas and domain and
  certificate requirements before provisioning. The direct EC2 API without WAF remains agreed.

### Live updates

- Use SSE as refresh hints and authorized HTTP snapshots as authoritative state. A checkpoint must
  evidence that relevant earlier committed changes have been handled; a heartbeat alone cannot do
  so. Handle snapshot/hint races, stalled dispatch, restart, reconnect, backgrounded tabs and slow
  clients. When freshness cannot be established, show potentially stale state and disable bidding
  until a fresh snapshot and renewed delivery evidence; browsing may remain available. Scope stale
  state to affected audiences only when reliably known. Disconnect slow streams rather than permit
  unbounded backlogs. End private stream access when the applicable session or permissions expire
  or are revoked; define and test the detection delay.
- If a narrower affected scope cannot be established reliably, disable bidding across the affected
  bidding view. When freshness is lost while a bid is being processed, allow the bidder to see or
  recover its authorized authoritative decision; keep new bids disabled until freshness returns.
- Test initially for changes to appear within two seconds from commit under the tested capacity
  envelope and for freshness evidence to expire after eight seconds. These are test targets, not
  measured guarantees; the existing two-second checkpoint interval is a separate target. Prove
  races, stalled delivery, restart, recovery and representative load before relying on the protocol.
  If the design cannot meet its requirements, return alternatives for review.
- Treat the eight-second expiry as a target for recent delivery evidence, not a promise that a
  suspended browser will visibly change on time. Check freshness on resume and immediately before
  submitting a new bid; if it cannot be established, disable bidding and recover with a fresh
  snapshot and renewed evidence. Determine and verify actual timing, browser behavior and capacity
  during implementation and release checks.

### Currency and finance

- First release supports CAD only. Choose and disclose currency before publication, keep it fixed,
  and explicitly record and display CAD. Store and calculate amounts exactly, accept at most two
  decimal places, and round calculations to the nearest cent, with exact half cents away from zero.
  Calculate buyer premium and seller commission per sold lot, round each to cents, then sum.
  Financial records retain source amounts, rates, rounding and line amounts needed to reproduce
  totals. Issued and finalized documents do not silently change when source records change.
- Owners or finance staff review invoice lots, premiums, taxes, charges, instructions, due date and
  total before issuance. Staff-entered taxes and charges have descriptions and separate lines. An
  issued invoice remains available if its email fails; the failure is visible for follow-up.
- Correct payment records through separate attributable entries, retaining the original, actual payment date, entry time and actor. Financial access restrictions also apply to exports, audit views and documents.
- Recheck lot eligibility and absence from another finalized settlement when finalizing a draft;
  conflicting concurrent invoice or settlement actions must not both succeed. A later buyer-payment
  correction or refund flags the related finalized settlement for finance review and does not
  automatically change it. Detailed financial reconciliation mechanics remain open.

## First-client acceptance and sellers

- First-client acceptance should cover a complete timed auction from setup through bidder
  participation, recorded outcomes, invoicing, payment handling and seller settlement. It includes
  staff exception handling and provider operations and recovery. Detailed acceptance scenarios and
  evidence remain to be specified.
- An auction can contain lots from multiple sellers; the auction business settles with each seller.
  The detailed settlement workflow remains to be specified.
- For first release, the auction business collects payments outside AuctionPro; staff record and
  reconcile them in the application. The detailed workflow remains to be specified. Automatic
  payment capture remains out of scope.
- First-release seller settlements allow the auction business to deduct commission from seller
  proceeds. The calculation, taxes and adjustments remain to be specified.

## Soft-close configuration

- An auctioneer may set an optional maximum number of extensions before bidding opens. After the
  limit is reached, otherwise valid bids can still be accepted before the deadline, but they no
  longer extend it. Without a limit, qualifying bids can continue to extend the deadline.
- For shared closing, qualifying extensions count against the shared deadline's limit. For
  individual closing, each lot has its own count against the configured limit.
- The closing mode, trigger window, extension duration and extension limit remain fixed once
  bidding opens. Exceptional intervention remains open.
- The extension duration must be at least as long as the trigger window; configurations that do
  not meet this requirement are rejected.
- A qualifying bid decision at or after the start of the trigger window and before the effective
  deadline calculates a candidate deadline as decision time plus extension duration. If the cap
  permits and the candidate is later than the current deadline, advance to the candidate and
  increment the applicable count once. If the candidate equals the current deadline, leave both
  the deadline and count unchanged. In particular, this equality can occur at the inclusive
  window start when duration equals the window.
- An ordinary postponement changes the applicable deadline without consuming or resetting its
  existing extension count.
- A configured extension cap is a positive whole number; an omitted cap means unlimited
  extensions.
- Both the trigger window and extension duration must be greater than zero.

These decisions add detail to the agreed shared and individual closing directions in the
[auction rules](auction-rules.md). The detailed interaction with staggered
scheduling, implementation and verification remain open except as decided below.

## Staggered scheduling and shared closing

- Shared closing supports staggered groups of lots. Each group has its own shared deadline;
  a qualifying bid extends the deadline for all open lots in that group, not other groups.
- Extensions can cause groups to overlap or finish in a different order. Preserving gaps between
  groups is not an approved shared-closing rule.
- After bidding opens, owners and auction managers may postpone an open lot's deadline or a
  shared-close group's deadline. They must provide a reason; record who made the change and show
  the new deadline promptly to bidders. Ordinary schedule edits cannot shorten a deadline or
  reopen a lot whose deadline has passed. Exceptional intervention remains to be specified.
- Assign lots to shared-close groups before bidding opens. Ordinary schedule edits cannot move
  lots between groups after bidding opens; exceptional intervention remains to be specified.
- Auctioneers can order lots and generate a staggered schedule from a starting deadline and
  interval. Individual deadlines or shared-group assignments can be adjusted before bidding
  opens. Show the resulting deadline for each lot before publication and to bidders afterward.
- In shared-close schedule generation, an auctioneer can specify a number of consecutive ordered
  lots per group and adjust group assignments before bidding opens. Before applying a regenerated
  schedule, present its deadline and group-assignment changes for staff review and confirmation;
  regeneration can replace prior manual edits only after that confirmation.
- If the chosen group size does not divide the lot count, put the remaining consecutive lots in
  a final smaller group. The generated stagger interval must be greater than zero.
- Before bidding opens, staff may manually assign the same deadline to different individual lots
  or shared-close groups. This does not change the positive generated-interval rule.
- Each auction has a named time zone for schedule entry and display. Store and compare deadlines
  as unambiguous instants, show the zone to staff and bidders, and require staff to resolve an
  ambiguous local time at a daylight-saving transition before applying the schedule.
- Reject nonexistent local times, such as those skipped by a daylight-saving transition, and ask
  staff to choose a valid time. Generated stagger intervals represent elapsed time across clock
  changes. Every lot deadline must be later than bidding start; before a pre-opening postponement
  of the start that would violate this, staff must first adjust the affected deadlines.
- A lot added after publication must have a valid deadline and, in shared-close mode, exactly one
  group before it becomes visible to bidders. Before bidding opens, moving a lot to another shared
  group gives it the destination group's deadline.
- A generated shared-group size is a positive whole number. The auction time zone is fixed upon
  publication; any later change requires the exceptional-intervention process. Reject confirmation
  of a regenerated schedule if the underlying schedule changed since its preview; require a fresh
  review. Show bidders a postponement's reason and revised deadline; audit the actor and change.
  Withdrawal of a lot does not change its shared group's deadline or extension count for other
  open lots.
- In a generated schedule, the starting deadline applies to the first individual lot or shared
  group; add the selected interval for each subsequent lot or group. For a published schedule
  edited before bidding opens, show bidders updated deadlines and a visible change notice, and
  audit the staff action. Notification delivery requirements need separate review.
- Scheduling details, intervention, implementation and verification remain open. This decision
  does not establish that the behavior is implemented or accepted for release.

## Invoicing and payment records

- The owner approved the [invoice and financial-logbook direction](../../docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md): use signed entries with attributable history; reverse both sides of a deposit application together, and handle a wrong-invoice payment as two linked steps. Reasoned corrections and reversals are exempt from the ordinary held-deposit limit. Retain action request keys for the life of their accounts. Settlement workflows remain for #17; this design is not implemented or verified.

- Once all lots in an auction have final outcomes or are withdrawn, staff may prepare one draft
  invoice per winning bidder covering that bidder's won lots. Staff review and issue the invoice;
  issuing it does not collect payment automatically.
- Owners and finance staff may record multiple external payments against an invoice, including
  amount, date, method and a reference where available. Show the amount paid and balance due and
  retain an attributable history of corrections. Detailed financial workflows remain open.
- Support an auction-level buyer's premium percentage, shown separately on the invoice. Authorized
  staff enter and review applicable tax and other charges as separate lines before issuing; the
  application does not determine tax law or tax rates.
- Set the buyer's premium before publication and keep it fixed for the auction. Publish the
  percentage and the auction business's description of applicable taxes and other buyer charges
  with the auction details and terms.
- Do not automatically apply a registration deposit to an invoice. Authorized staff record an
  externally held deposit as an invoice payment when applied, or record its external return when
  refunded. Keep registration proof distinct from the later financial action.
- When preparing an invoice, an owner or finance staff member sets its due date and chooses or
  enters the auction business's external payment instructions. Show both on the issued invoice.
- Record a payment correction or externally performed refund as a separate, attributable entry
  with a reason. Preserve the original payment, update the outstanding balance and make the
  change visible to finance staff.
- Record actual external payments even when they exceed the invoice balance; show the resulting
  credit separately from the amount due. Do not automatically apply or refund the credit. Staff
  record external refunds or corrections with a reason.
- A bidder can see their issued invoice, recorded payments, remaining balance and any recorded
  refund or credit. Finance staff can see the corresponding full records; other bidders cannot.
- After an auction ends, show staff bidders with recorded deposits and no winning lots for external
  return and recording. Do not automatically return money or treat accepted proof as a refund.
- If a buyer payment is corrected or refunded after the associated seller settlement is finalized,
  show the affected invoice and settlement to finance staff for follow-up. Do not silently change
  the finalized settlement or automatically recover money; use the auditable correction workflow.
- On issuance, make the invoice available to the winning bidder in the application and send an
  email notification with the amount, due date and auction business's payment instructions.
  Email failure does not undo issuance and is visible for follow-up.
- Show overdue invoices to authorized staff for follow-up. Passing the due date does not
  automatically cancel the sale, transfer the lot or alter its recorded outcome. Staff handle
  the situation through a separately specified, auditable exception workflow.

## Seller settlement

- Finance staff manually select eligible lots for each settlement from a view showing those lots and their amounts. Staff download the finalized statement and provide it to the seller externally. Staff record multiple external seller payments against the finalized settlement, with the remaining balance and separate attributable correction entries. The owner accepted the [settlement design proposal](../../docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md) with its remaining decisions and verification blockers; it is not implemented or verified.

- Staff may prepare a seller settlement for sold lots whose buyer invoices are fully paid. Show
  sale proceeds and commission separately and record the eventual payment to the seller as an
  external action. Leave lots on unpaid invoices for a later settlement. Calculation, taxes,
  adjustments and the detailed workflow remain open.
- Authorized staff may set a commission percentage per seller in an auction. Calculate it from
  that seller's sold lot prices, show it on the draft settlement, and preserve the rate used when
  finalizing the settlement.
- Authorized staff may add described positive or negative adjustments to a draft settlement,
  with applicable tax as a separate line. Show the resulting amount due before finalization and
  retain the details in settlement history.
- Authorized staff can produce a statement for each finalized settlement and provide it to the
  seller outside AuctionPro. It shows included lots, sale proceeds, commission, adjustments and
  the amount due; a seller portal remains out of scope.
- Owners and finance staff may record multiple external payments against a finalized settlement,
  including amount, date, method and a reference where available. Show the amount paid and balance
  outstanding, with attributable correction history.
- A seller may have multiple settlements in an auction, each containing selected eligible lots.
  A lot cannot appear in more than one finalized settlement except through the separately
  specified correction process.
- Record the agreed commission rate before finalizing a seller's first auction settlement. Show
  the rate and calculation on draft settlements and seller statements. Later settlements use the
  then-agreed rate; finalized settlements retain the rate actually used.
- Maintain reusable seller records with contact details and assign each lot to one seller. Limit
  seller contact and settlement information to staff whose work requires it; sellers do not get
  portal accounts in the first release.

## Financial exports

- Owners and finance staff may export invoice, payment and seller-settlement records for
  reconciliation. Apply the same access restrictions as the application and retain traceability
  to source records.

## Staff access

- Support staff cannot see bidder names or contact details when investigating auction problems.
  Their operational views may use auction status, error categories and opaque reference IDs for
  triage. The detailed action and field matrix and its implementation remain to be reviewed.
- Finance staff may approve or reject bidder registrations and set winning-lot limits. Owners and
  auction managers retain those permissions. Current authorization and audit requirements apply.
- Finance staff may view auction and lot status, current bids and final outcomes, but may not
  create, edit or publish auctions.
- Owners and finance staff may prepare and issue invoices; record buyer payments and
  deposit returns; prepare and finalize seller settlements; and record seller payments.
  Auction managers may view auction outcomes but cannot perform these financial actions unless
  they also have the finance role.
- Only the account owner may grant, change or revoke staff roles; auction managers, finance staff
  and support staff cannot grant staff access or change their own or others' roles.

## Bidder eligibility

- When unable to participate, a bidder sees the requirements still to be satisfied and the next
  action they can take, such as accepting terms, submitting proof or waiting for staff approval.
  Private staff notes and review details are not shown to the bidder.
- When staff approve or reject an auction registration, the bidder sees the decision in the
  application and receives an email. The email does not include private staff notes.
- Staff must provide a short bidder-facing reason when rejecting a registration. Show that reason
  in the application and decision email, separately from private staff notes.
- A bidder whose registration is rejected may correct the issue and resubmit while registration is
  open. Keep the same registration and retain the earlier decision in its audit history. See
  [registration identity](#registration-identity---2026-12-06).
- Bidders may register and submit corrections after bidding opens. They may participate only
  after meeting all requirements and receiving approval.
- The auctioneer may set an optional registration deadline before the auction closes. Without a
  configured deadline, registration remains open during bidding.
- The registration deadline applies to new submissions and resubmissions. Staff may still approve
  or reject registrations submitted before it. Bidders see the deadline before registering and,
  when registration is closed, see that state rather than a form they cannot submit.
- Without a configured registration deadline, registration remains open until the last open lot
  reaches its effective deadline. Staff may review submissions made before registration closed;
  approval does not reopen a closed lot.
- An email failure does not reverse a recorded registration decision. Make the failure visible for
  staff or provider follow-up.
- An auctioneer may extend the registration deadline after bidding opens. Show the updated deadline
  to bidders and record who changed it.
- Bidders must explicitly accept the auction's terms before becoming eligible to bid. Record the
  version accepted and when.
- An auction may require no deposit; do not request deposit proof for such an auction.
- A bidder can see their winning-lot limit and the number of lots they currently lead or have won,
  using current authoritative state.
- After submitting a registration, a bidder sees a pending-review state while awaiting staff review.
- The auctioneer sets any required deposit amount per auction; bidders can see it before registering.
  Authorized staff manually record whether submitted proof is accepted, with the decision attributed
  to the staff member. Automatic deposit verification remains out of scope.
- Set the deposit requirement and amount before publication and keep them fixed through bidding.
  An exception affecting an individual bidder requires an explicit, audited staff decision.
- Authorized staff may raise a winning-lot limit at any time. Ordinary changes cannot reduce it
  below the number of lots the bidder currently leads or has won. Require a reason and audit
  every limit change.
- Staff provide a bidder-facing reason when rejecting proof, separate from private notes. A bidder
  may submit replacement proof for review; retain the earlier review in the audit history.
- Bidders can read the auction terms before explicitly accepting them; registration alone does not
  constitute acceptance.
- Auction terms are locked when the auction is published. Any exceptional correction after
  publication requires a separately specified process that preserves accepted versions and
  addresses affected bidders; terms must not silently replace what bidders accepted.

## Bidding and outcomes

- The lot page shows the current bid, the next required bid and the applicable deadline.
- A bidder sees whether a submitted bid was accepted or rejected, with an understandable reason and
  available next action for a rejection. Current leading status uses authoritative lot information.
- An accepted bid is binding. Bidders may raise their own proxy maximum before the lot closes, but
  cannot retract an accepted bid or lower a maximum through the ordinary bidder interface. Staff
  exceptions require a separately specified, auditable process.
- Owners and auction managers may withdraw an open lot, including one with bids. Show it as
  withdrawn, notify affected bidders by email and do not automatically award it. Record the
  withdrawal and its effect on winning-lot counts together.
- Bidders can see whether a closed lot was sold or passed after the outcome is recorded. A winner
  sees the outcome in the application and receives an email; delivery remains separate from the
  closing transaction.
- Published auctions and lots are publicly browsable, with auction details, dates, terms and
  registration requirements, and lot descriptions, photos, current bids and deadlines. Drafts are
  hidden. Visitors sign in to register or bid; bids are accepted only after bidding starts.
- Owners and auction managers can create and edit drafts and explicitly publish auctions.
- Owners and auction managers may add lots after publication but before bidding opens. Adding
  lots once bidding has opened requires a separately specified exception process.
- Before bidding begins, owners and auction managers may postpone a published auction's bidding
  start time with a reason and audit record; show the updated time to bidders. Ordinary edits
  cannot move the published start time earlier.
- Owners and auction managers may cancel a published auction before bidding opens, with a reason
  and audit record. Show the cancellation publicly and notify registered bidders. Cancellation
  after bidding opens requires a separately specified exception process covering bids and deposits.
- Staff may publish collection location, dates and instructions with the auction. Include those
  instructions or a link with the winner's issued invoice; arranging collection remains outside
  the application.
- Owners and auction managers may correct a published lot's description and photos; record the
  change and make the correction visible to bidders. Once bidding opens, ordinary edits cannot
  change the opening bid or minimum increment. Material changes that would make existing bids
  unfair require a separately specified exception process.
- Bidders confirm their bid amount before submission, can see their own bid history and results,
  and see when they are outbid. Other bidders' names and contact details remain private. Outbid
  notifications are sent by email separately from the bid transaction. Current deadlines are
  displayed after soft-close extensions.
- Subject to role permissions, staff can see auction status, lots and bidding activity, registration
  and proof review queues, sold and passed outcomes, and consequential audit history. Failed
  notification deliveries are visible for staff or provider follow-up.

## Access, sessions and audit

- Current identity and permissions govern private operations. Owners manage staff; managers operate
  auctions and bidder readiness; finance staff review readiness and proof within their role; support
  has limited operational access without payment evidence, deposit amounts or private review notes.
  Bidders access their own permitted records. The detailed action and field matrix remains open.
- Following completed revocation, deny subsequent private requests. A mutation that has passed its
  protected authorization decision point may finish before revocation completes; an existing read
  or issued proof link may continue until it finishes or expires. Link lifetime, storage revocation
  and security review remain open.
- Staff and bidders use separate Cognito sign-in. Browser credentials are held in tab memory, with
  a five-minute access-token lifetime, a 15-minute ID-token lifetime and an eight-hour rotating refresh lifetime. The five-minute access-token direction supersedes the earlier 15-minute access-token choice. Reload or tab
  closure requires sign-in again. Sign-out clears the tab and attempts remote revocation; offline
  verification may not detect Cognito-only revocation until access-token expiry. This direction has
  not been implemented or accepted for release; detailed session implementation remains open.
- Consequential business changes and their required audit and related effects succeed or fail
  together. Audit records include actor, time and relevant resources, with appropriate before/after
  state; ordinary users and workers cannot silently rewrite or delete history.
- Audit views use explicit action-specific, role-appropriate fields, including in exports and alternate
  paths. Unknown actions expose only reviewed common fields. Proof contents, private links, staff
  notes, free-text reasons and email contents are not exposed merely because they are attached to an
  event. Authorized proof viewing and review are audited without recording document contents or links.
  Event-level fields, denial categories, retention and exceptional corrections remain open.
- Reauthorize bid replays; return the original result without repeating effects, and reject a changed
  request. Denied replay must not reveal or overwrite the stored result.
