# Product and architecture decisions

This document records decisions confirmed during the first-release product-spec interview. These
are product decisions, not evidence of implementation, verification or release acceptance. The
versioned product spec will synthesize them; reconcile affected architecture contracts when the
design is reviewed. Outstanding work is recorded in [restart open work](../../roadmap/restart-open-work.md).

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

These decisions add detail to the agreed shared and individual closing directions in the
[auction rules](auction-rules.md#17-soft-close-rules). The detailed interaction with staggered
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
- Scheduling details, intervention, implementation and verification remain open. This decision
  does not establish that the behavior is implemented or accepted for release.

## Invoicing and payment records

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

## Financial document corrections

- Preserve an issued invoice or finalized settlement when correcting it. An authorized staff
  member creates an attributable correction with a reason; retain the original and corrected
  amounts in the history. The correction and payment-reconciliation workflow remains to be
  specified before implementation.
- A correction identifies the original document, changed amounts and reason. Show the revised
  balance alongside the original and retain payment history. Staff explicitly record any external
  refund or additional payment; the correction itself moves no money.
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
- Owners and finance staff may prepare, issue and correct invoices; record buyer payments and
  deposit returns; prepare, finalize and correct seller settlements; and record seller payments.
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
  open. Retain the earlier decision in the audit history.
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
  initial 15-minute access and ID tokens and an eight-hour rotating refresh lifetime. Reload or tab
  closure requires sign-in again. Sign-out clears the tab and attempts remote revocation; offline
  verification may not detect Cognito-only revocation until access-token expiry. This direction has
  not been implemented or accepted for release; see the session design for remaining details.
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
