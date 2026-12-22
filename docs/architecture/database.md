# Database

Part of the [architecture overview](../Architecture.md). The status and review boundaries stated below apply to each section.

### Database

#### AuctionPro first-release database design

**Reconciliation in progress:** The owner selected one seller and one closing time per auction,
permitted adding and removing lots at any time, and reaffirmed that lots derive their seller from
the auction. A seller may have multiple auctions with different seller-specific settings. References below to
lot-level seller assignment, staggered or individual deadlines, and restrictions on lot additions
are historical where they conflict. The revised transaction and financial contracts are not yet
approved; see the [lot direction](../../issues/story-002-prepare-and-publish-an-auction/02-lot-slice-proposal.md).

**Version 0.6 · Owner-approved direction, 2026-12-06 · Physical reviews and verification pending**

The owner approved this proposal on 2026-12-06. Approval includes its staged reviews and open
decisions. The SSE alternative and proof cutoff edge remain questions for the owner. Sale-fact
ratification, actual database privileges, lock behavior and capacity remain review or verification
gates. Approval records the design direction and does not establish implementation or release
acceptance.

AuctionPro runs timed auctions for one business per installation. Bidders register and submit
private proxy maxima. Staff review eligibility, issue invoices, record external payments and
settle with sellers. The web applications include previews. The Express API and PostgreSQL schema are being rebuilt;
the protected registration read and auction publication slices have been implemented locally.

PostgreSQL owns current authorization, business decisions and durable history. Express verifies
Cognito access tokens, sets transaction-local identity and calls narrow database operations.
Workers do external I/O after commit. The first migration candidate lets a bidder read their own
registration. Bid, close and financial SQL get separate physical
reviews. The [product spec](../../specs/001-first-release/spec.md) and [architecture
contracts](../Architecture.md) govern this proposal.

##### Recommendations

| Decision | Recommendation and reason |
| --- | --- |
| Account boundary | Use the shared `account` row in the first migration. Keep verified identities in `account_identity` and reference the account from registration. Later staff accounts and bidder profile data can reference the same key. This avoids a bidder-only migration and keeps suspension in one place. |
| Protected registration read | Use invoker RLS, a small read role and a fixed response projection. Review the exact columns visible under the policy and verify transaction-local context with the real pool. Add indexes for account-side identity and auction-side registration lookups. |
| Bid idempotency | Claim the bidder's idempotency key before the auction lock, **inside the same transaction** as the decision. A rollback frees the key and a commit retains the original decision, including business rejections. Replay requires current access to the stored resource. |
| Effective deadlines | Store the current deadline and extension count on the close group. Use one-member groups for individual closing so the same lookup serves both modes. Snapshot the governing deadline for a terminal lot. This makes a group extension one row update even when many lots share its deadline. |
| Sale and payment facts | Freeze hammer price, rounded buyer premium and sale subtotal at close, together with the winning and seller references. Keep the auction lock for invoice issue. Issuance owns taxes, charges and invoice total. Derive paid status from signed entries under the invoice lock for financial decisions. |
| Winning-lot limits | Store the limit on each auction registration and count leading open lots and won lots in that auction. Use the auction lock for limit checks and changes. The account lock orders global access changes. |
| Proof receipt | Propose server-observed finalize time after upload and decision locks, conditional on a committed receipt for the exact stored version and digest. Ratify the cutoff edge before implementation. |
| Live updates | Use authorized invalidations to fetch HTTP snapshots. Review removing ordered checkpoints and renewed delivery evidence as an explicit product change. The accepted freshness safeguard governs until that decision. |

The [bid transaction contract](bidding-and-closing.md#bid-transaction-contract) already proposes
request-then-auction locking and one shared deadline per group. This revision adopts those
candidates. The physical review still has to verify lock behavior, effective privileges and
capacity with the actual SQL.

##### Records and enforcement

The middle column describes schema and grant enforcement proposed for each slice. The right
column describes rules the database operation must enforce within its transaction. Review both
together before granting runtime access. [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html)

| Records | Keys, constraints, RLS or grants | Database command rules |
| --- | --- | --- |
| Account and verified identity | The verified tuple is unique and references an account. Registration and staff accounts use the same account key. | Check current account activity, pool and permissions. Preserve immutable online identity bindings. Coordinate global status changes on the affected account. |
| Auction, lot, seller, terms and close group | Composite foreign keys keep group membership within its auction. The group has one effective deadline and extension count, so its open lots resolve to the same value. | Require a valid group and deadline before bidder visibility. Enforce publication, use one-member groups for individual close, reject stale schedule previews and preserve ordinary edit boundaries. |
| Registration, submission, terms and proof | One registration per bidder account and auction. Child records reference the registration. A unique attempt reference permits at most one published clean proof per attempt. | Retain each submission and attributed review. Bind the exact object version and digest. Check receipt timing and current proof, enforce limit reductions against leading plus won lots, and keep auction state unchanged when approving a registration. |
| Bid idempotency key, accepted bid and lot outcome | One request per bidder account and key. Same-auction composite references tie accepted bids to their lot and registration. A unique lot outcome prevents a duplicate terminal result. | Complete a new owned key before commit. Keep a replayable business rejection or acceptance. Enforce price, eligibility and time, select one winner and create any extension, outcome, audit and intent atomically. |
| Sale, invoice and lines | One sale per sold lot and one invoice per winner and auction. Composite references tie the winning bid and registration to that lot/auction and sale lines to the matching invoice and sale. Unique invoice sale lines prevent duplicates. Sale writes are insert-only on the closing path. | Verify the seller and winner at close and freeze the sale facts. Issue only after all lots are terminal and the reviewed invoice covers the winner's complete sale set. Freeze amounts and instructions at issue. |
| Deposit, payment and correction | Signed entry belongs to exactly one invoice or deposit account by foreign keys and a row check. Action-key uniqueness protects retries. | An application debits the held deposit and credits the matching winner invoice together. A linked reversal preserves the original entries and reverses both sides together when applicable. Check ordinary available funds under lock. |
| Settlement and allocation | Composite references bind each allocation to the sale, seller and matching buyer invoice line. A partial unique index on `lot_id WHERE active` allows one active finalized allocation per lot. | Recheck the named review, derived paid status and current commission. Freeze the statement and preserve finalization, allocation and correction history. |
| Audit and outbox | Unique `(event_id, purpose, recipient)` prevents duplicate intents for the same durable event and approved recipient key. Runtime audit writes are insert-only except for the owner-approved deletion of a never-published draft and its auction and lot audit through the restricted draft deletion operation. | Give each logical action a stable event identity from its request or terminal transition, and commit required audit and intents in the same transaction. External delivery follows commit. |

Use exact numeric intermediates and CAD integer cents. Store accepted instants as
`timestamptz` and keep the auction's named time zone for schedule entry and display. Sample
`clock_timestamp()` once after decision locks and fresh reads. Preserve that precision through
the adapter and test the exact boundary. [PostgreSQL time types](https://www.postgresql.org/docs/current/datatype-datetime.html) ·
[Clock functions](https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT)

##### From publication to a recorded sale

**Publication and registration.** Staff publish auctions and may edit the named
time zone, versioned terms, buyer premium and deposit requirement after publication. Each visible lot needs a seller
and a valid deadline after bidding starts. Staff may add lots to a published auction before bidding
opens, with a valid deadline and group before bidder visibility. Post-opening additions require the
separately specified exception process. Record and disclose later catalogue corrections. Generate
staggered deadlines from the first deadline by positive elapsed intervals. Shared groups take
consecutive ordered lots, including a smaller final group. Reject nonexistent local times and
require staff to resolve ambiguous times. Regeneration previews include overwritten manual edits.
Confirmation against a stale schedule revision requires a new preview. [Accepted publication and catalogue rules](decisions.md#bidding-and-outcomes)

A bidder explicitly accepts the published terms. A configured registration cutoff applies to new
submissions and resubmissions. Otherwise the last open lot's effective deadline governs. Preserve
the submitted terms, evidence and decision on each attempt. Active staff can review timely submissions afterward, record a reason and set a limit. An ordinary limit
reduction must cover the bidder's leading and won lots in that auction. Derive the count from the
current leader on open lots and committed sales for that registration while holding the auction
lock. Keep the current leader and displayed price as a projection of accepted bids. Approval
changes the registration. Lot lifecycle stays with the auction commands.
Active staff have all staff privileges, including financial actions and staff account administration.

**Private proof.** Where a deposit is required, the API proposes streaming one JPEG, PNG or PDF
of up to 10 MiB to private, encrypted, versioned installation storage. Enforce the byte cap while
streaming and compute SHA-256 over the bytes sent. Bind the byte length and digest to the exact S3
version returned by the successful upload. The scanner rehashes that version before publishing a
clean result. If a future review selects presigned upload, the proposed verification is to fetch
and hash the exact bounded version before binding it. An ordinary `HeadObject` response alone
cannot establish a full-object SHA-256. [Proof security review](identity-and-proof.md#private-deposit-proof) · [S3 HeadObject checksum fields](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)

The proposed timeliness rule is **server-observed finalize time**. After storage confirms the
upload, a short transaction acquires the receipt locks, rereads the applicable submission window
and samples database time. The proposed rule requires the sampled time to fall strictly before
the cutoff. Bind the verified version, length, digest and sampled receipt time atomically. Only
a committed receipt can qualify, and scanning may finish after the cutoff. The owner must confirm
whether a receipt timed before the cutoff but committed just after it qualifies. An upload needs
a committed receipt to establish timeliness. Reconcile an uncertain attempt by looking for its
committed receipt first. If recovery
needs to bind an independently verified version, use the same locked finalization and timing rule
without backdating. Review the bidder-visible failure and retry outcome before implementation.

Keep the previous proof current until a clean replacement is published for manual review. Approval
creates no cash entry. Authorize the bidder's own access or active staff access, record required access audit, then stream the authorized version. Retain referenced versions and gate orphan deletion on reviewed grace periods, retention,
legal holds and reference checks.

**Bid decision.** Keep each binding private maximum and its acceptance order. The first maximum
at or above opening leads at opening price. A competing maximum must meet the next required bid
and the bidder must have room under the leading-plus-won limit. Earlier accepted maxima win ties.
A leader may raise their maximum by a positive amount without raising the displayed price by that
act alone. A valid challenger may be immediately outbid. With a CAD 10 increment, a CAD 200 maximum
against CAD 155 leads at CAD 165. Retain enough history to explain the public price without exposing
private maxima or bidder identities. The complete increment and proxy algorithm still needs review.

The extension window starts inclusively and ends at the effective deadline, exclusively. Window
and duration are positive and duration is at least the window. The candidate deadline is decision
time plus duration. Accepted self-raises and immediately outbid maxima qualify. An omitted cap is
unlimited. At the cap, bids can still succeed before expiry. An ordinary postponement lengthens an
open lot or group's deadline, records the actor and bidder-visible reason, and preserves its count.
Withdrawal ends competition on that lot and releases its leading position in the same transaction.
Suspension leaves previously accepted bids in history.

**Deadline reads and closing progress.** Resolve every open lot's deadline by joining its
group on auction and group ID. A qualifying extension or postponement updates the group row.
The terminal outcome keeps the deadline that governed that lot at its transition. Withdrawal
leaves the group deadline and extension count intact. For due selection, start with an index on
`close_group(effective_deadline, auction_id, id)` and an open-lot partial index on
`lot(auction_id, close_group_id, id)`. Use a bounded candidate batch in deadline, auction and lot
order, with a per-auction limit so a single large group leaves room for other auctions.
Recheck each lot's current group deadline after taking its auction lock. Commit each sold or
passed transition separately. Restart from due open lots after interruption. Track
oldest overdue age and last failure, and verify progress in another auction when one stays busy.
An expired group with remaining open lots is finalizing. Benchmark the join and closing backlog
with staggered and overlapping groups and historical terminal lots.

##### Financial documents and entries

The close command inserts one immutable sale per sold lot with auction, lot, seller, winning
bid and registration, currency, hammer price, exact published premium rate and rounded premium.
Use `buyer_premium_cents = round(hammer_price_cents * buyer_premium_rate)` with a fractional
exact rate, and `sale_subtotal_cents = hammer_price_cents + buyer_premium_cents`. Use a row
check for the arithmetic and restrict `INSERT` to the closing command's execution role under
RLS. Grant ordinary roles and commands neither `UPDATE` nor `DELETE` on sales and keep
references non-cascading. A completed sale remains the historical record. Separately authorized,
attributed corrections carry their own financial effects. The owner must ratify this contract
before closing and financial interfaces depend on it. [PostgreSQL numeric types and rounding](https://www.postgresql.org/docs/current/datatype-numeric.html)

After all lots are terminal, staff review the winner's complete sale set.
Keep the auction lock on issue and reread the terminal outcomes and complete sale set under it.
Only reconsider that lock after ratifying and enforcing a fixed lot set for issuance, immutable
terminal outcomes and immutable sale facts. A freeze on ordinary additions once bidding opens fits
the accepted catalogue workflow. The review must prove that permitted reactivations or other
exceptions cannot invalidate the completeness check or the issued sale set.
Keep drafts private. On issue, copy the sale inputs and rounded amounts into invoice lines and
freeze the separately described staff-entered taxes and charges, invoice total, due date,
payment and collection instructions. Invoice total is the sum of sale subtotals plus its taxes
and charges. Seller commission uses hammer price. For two sales of CAD 10.05 and 20.05, a 10%
premium gives CAD 1.01 and 2.01, and sale subtotals of CAD 11.06 and 22.06. With CAD 1.50
tax and a CAD 2.00 charge, the invoice totals CAD 36.62. Two external payments of CAD 20
produce CAD 3.38 credit. An external refund of that credit leaves the invoice fully paid.

Record actual date, entry time, actor, amount and applicable method or reference for each external
action. A signed entry belongs to exactly one invoice or deposit account. Reverse a mistaken entry
with a linked opposite entry and reason. Reverse both sides of a deposit application together.
Ordinary partial applications and returns cannot exceed recorded deposit funds. Surface no-win
deposits and overdue invoices for staff follow-up. Preserve a stable action key, payload and result
through the life of either affected account. Separately keyed recordings of the same external
transfer require finance reconciliation.

Derive an issued invoice's net paid from payments, refunds, deposit applications and linked
reversals. Compute balance as issued total minus net paid, due as the positive part of balance,
and credit as the positive part of negative balance. For an ordinary positive-total issued
invoice, fully paid means balance is zero or negative. Evaluate this after locking the invoice
when finalizing a settlement or recording a payment change. A finalized statement retains the
paid and credit facts used at its own review and finalization. Finance still needs to confirm
settlement eligibility for zero-total invoices.

A settlement draft selects sold lots for one seller and auction whose issued buyer invoices are
fully paid. A draft reserves no lots. Persist the review ID, reviewer, time, draft revision, selected
sales, paid and credit facts, commission agreement version, adjustments and tax. Finalization names
that review and compares its inputs under lock. A stale review needs a fresh staff decision.
Freeze the seller details used, ordered lines, rounded commission per lot, descriptions, tax and
adjustment directions, totals and calculation version. Staff can reproduce the statement from the
snapshot. A negative payable blocks review and finalization pending a business decision.
Record actual seller payments, returns and reasoned corrections separately. Show overpayments and
affected allocations for follow-up. The system records external money movement only.

##### Delivery and live reads

Start with registration approval. Commit one outbox intent with the decision and audit. A narrow
worker claims a bounded batch, commits the claim and sends through SES. Match completion to the
claim so a delayed worker cannot overwrite a later resolution. Retry definitely unsent attempts
with bounded backoff. An expired claim or ambiguous response needs attributable staff follow-up
because SES may already have accepted the message. Track pending age, provider acceptance and
failed or uncertain attempts. Confirm verified-recipient selection and resend permissions before
the first email slice. Reconcile external sending evidence before resuming after a restore.

###### Auction state and SSE

Commit refresh intent with relevant mutations. Authorize the SSE audience on the server, including
bidder-specific eligibility and cross-lot limit changes. Open the stream before the authoritative
HTTP snapshot and reconcile hints received during the read. Bound per-client queues, disconnect
slow clients, and test private stream access after expiry or revocation. The bid command always
checks authorization, eligibility, price, limits and deadline under the database transaction's
locks. The browser's freshness check controls when the UI enables new bids.

**Accepted behavior.** Follow the [bidding freshness contract](live-updates.md#bidding-freshness) for stale
state, recovery, delivery evidence and initial timing targets. An authorized bidder can recover an
already-submitted decision even when new bidding is disabled.

**Simpler candidate for owner decision.** Send an authorized invalidation with the aggregate type,
ID and a matching snapshot version or token. Fetch the authorized HTTP snapshot on a new or
unmatched hint, coalesce duplicates, and guard against responses from superseded requests. If a hint
arrives during a snapshot and the response cannot be shown to cover it, fetch again. On reconnect,
accept `Last-Event-ID` as an opaque resume hint and fetch a fresh snapshot after resubscribing.
Refetch on detected gaps, restart, queue overflow or browser resume. Keep the affected view stale
and new bid controls disabled during a detected interruption until the stream and snapshot recover.
This design needs neither an ordered replay log nor periodic client polling. [WHATWG SSE reconnect and event IDs](https://html.spec.whatwg.org/multipage/server-sent-events.html#server-sent-events)

This candidate drops ordered checkpoints and renewed delivery evidence as a condition for enabling
new bids. A silently stalled dispatcher could leave a stale price or deadline on screen while the
connection remains open. Event IDs and snapshot tokens alone cannot detect an unseen update or
show that dispatch has caught up. Ask the owner whether that UX trade-off is acceptable or bounded
delivery evidence is still required. Keep two seconds from commit to display as the test target for
the snapshot path. Revisit what detection and recovery bounds would replace the separate two-second
checkpoint and eight-second evidence-expiry targets if the owner changes the contract.

##### Transaction and lock order

Use Read Committed. Acquire the required account locks in ascending immutable account ID,
using `FOR SHARE` for a protected action and `FOR NO KEY UPDATE` for account or role changes.
Acquire the strongest required account mode at the outset. Check current access after the locks. Finance uses `FOR NO KEY UPDATE`
for draft, invoice, deposit and allocation coordination on stable keys. Auction writers then take `FOR NO KEY UPDATE` on one auction and reread in subsequent statements.
For multiple auction children, order writes by group, lot, registration, proof attempt and proof,
then by immutable ID within each type. Keep ordinary keys immutable and foreign keys
non-cascading. Sample decision time after the locks and fresh state reads, before the related
writes. Keep lock-taking calls out of read policies. The protected-read slice uses a statement
snapshot without taking account decision locks. [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) ·
[Bid transaction contract](bidding-and-closing.md#bid-transaction-contract)

Reserve PostgreSQL write functions for commands whose multi-row invariants need a single restricted
database entry point, such as bid submission, lot close, invoice issue and settlement finalization.
Use ordinary parameterized SQL for reads and routine operations such as claiming outbox work, in
explicit transactions where needed and within the reviewed grants and RLS. Each writer review
must identify the invariant the function protects and the direct writes it prevents.

Use separate statements for lock acquisition and fresh decision reads inside write functions.
Mark them `VOLATILE`. Where callers need execute-only access, use a non-login
function owner with only the required grants and RLS policies. Pin the function search path to
trusted schemas with `pg_temp` last and revoke default `PUBLIC` execution in the creation
transaction. [PostgreSQL function snapshots](https://www.postgresql.org/docs/current/xfunc-volatility.html) ·
[PostgreSQL function privileges](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY)

| Operation | Lock or wait order and boundary |
| --- | --- |
| Bid and self-raise | Account → bidder/request unique-index claim → auction → affected group and lot → accepted bid, completed request, audit and intent. The claim can wait on the first transaction before acquiring any auction lock. A replay reads the committed result after the claim wait, with current account and resource access checks and a separate authoritative snapshot. |
| Close one lot | Auction → due lot → terminal outcome and sale as applicable → audit and intent. Candidate selection takes no decision lock. On a short auction-lock timeout roll back that attempt and continue with candidates from other auctions. Recheck the deadline and terminal state on retry. |
| Publication, schedule edits, withdrawal and registration review or limit changes | Acting account → auction → relevant children in the order above → audit and intent. A registration review reads the bidder's current auction-specific facts under the auction lock. Global bidder activity remains independently enforced on bids. |
| Account suspension | Actor and target accounts in ascending ID order, with the stronger mode for the target, then audit. This path ends without acquiring auction locks. |
| Proof attempt, receipt, scan and manual review | Initial attempt creation locks the actor, enforces a unique upload action and checks ownership under RLS. It binds no receipt or eligibility. After transfer, receipt uses actor → auction → registration → attempt. A clean publication uses auction → registration → attempt → proof, with a narrow worker interface and a version/state recheck. Staff review uses actor → auction → registration → attempt → proof. Cleanup that only marks an unreferenced attempt ineligible locks just that attempt and commits before object deletion. Any cleanup that needs to change registration state must enter through the auction path. |
| Outbox claim and completion | Claim a bounded batch of ready intent rows with `FOR UPDATE SKIP LOCKED`, persist the claim token and commit. Completion or staff resolution uses a fresh transaction on the intent row, rechecks the claim, and writes any required audit. A staff resolution checks and locks its acting account first. Dispatch reads committed business references and acquires no auction or invoice decision locks. |
| Invoice review and issue | Acting account → auction → invoice/draft, if present. Read terminal outcomes and immutable sales, verify the reviewed set, then write issue snapshot, audit and intent. A subsequent payment path takes no auction lock. |
| Invoice payment, refund or correction | Acting account → invoice → signed entries and, where due is restored, follow-up rows referencing the invoice and committed allocation. A correction across invoices uses the two linked actions defined by the finance review. Follow-up resolution locks the invoice first and resolves settlement visibility through the allocation. |
| Deposit application and its paired reversal | Acting account → invoice → deposit → paired entries and any required follow-up under the invoice lock. A deposit-only receipt, return or reversal takes the acting account and deposit locks. |
| Settlement review, rate updates and finalization | Acting account → settlement draft for draft operations. Finalization continues to the commission pointer (`FOR SHARE`) → affected invoices in ascending ID order → selected lots in ascending ID order while lot locks are required → allocation writes and their unique-index checks in ascending lot ID order. A rate change takes a conflicting lock on the pointer before changing the version. For allocation corrections, take any required statement/draft locks and then the invoice locks. Seller payment recording takes the acting account and its statement lock. |

The recommended settlement path omits explicit lot locks once sale-fact immutability is ratified
and enforced and the actual lock graph is verified. Competing allocations use the partial unique
index on `lot_id WHERE active`. Keep the planned non-key update of the active flag so the prior
allocation can remain in history. A refund that commits first can leave the invoice unpaid and
block finalization. A refund that commits after finalization records follow-up when the invoice
again has money due. It references the invoice
and existing allocation, with no direct foreign key to the draft or statement. Confirm the
actual allocation key, update mode and any correction edge before implementing this path.
[Invoice and payment review](finance.md#invoicing-and-external-payment-records) ·
[Settlement review](finance.md#seller-settlement)

###### Implicit waits to verify in the writer reviews

The early bid claim can reference the already-locked bidder account. Store
the requested lot as scalar comparison data at claim time. Bind actual lot, registration and
accepted-bid references on completion under the auction lock. An accepted-bid insert follows
the existing account, auction, lot and registration keys. The decision references that accepted
bid only after its insert. Close and audit may also reference immutable account and auction keys.
Their foreign-key key-share checks are compatible with `FOR SHARE` and `FOR NO KEY UPDATE`.
In finance, invoice-line and allocation inserts check referenced sales and invoice keys.
The refund follow-up's allocation key-share check must coexist with an allocation's non-key
active-flag update while finalization or correction waits for the invoice. Use non-key updates on
the allocation and stable referenced keys. Prove the full wait path with actual FKs, triggers,
indexes and update statements, including the partial unique check. Trace uniqueness for all
command request keys. Keep a financial action's key scoped to its locked parent so another use
of that key queues at the same parent. Review every actual edge, including audit references, role
policies, cascades and any deferred checks, before authorizing that writer.
[PostgreSQL uniqueness checks](https://www.postgresql.org/docs/current/index-unique-checks.html) ·
[PostgreSQL foreign-key lock implementation](https://github.com/postgres/postgres/blob/REL_16_STABLE/src/backend/utils/adt/ri_triggers.c)

###### Bid idempotency-key table and replay

1. Authenticate and lock the active account. Scope the key to that bidder throughout the
   installation. Claim `(bidder_account_id, request_key)` with
   `INSERT ... ON CONFLICT (bidder_account_id, request_key) DO NOTHING RETURNING ...`. Store the
   canonical lot ID and maximum in CAD cents. Keep this claim and the decision in one transaction.
2. A returned row owns the attempt. Take the auction lock, check current resource access and
   eligibility, reread the decision facts and sample time. A missing or inaccessible resource
   gets the ordinary denial and rolls back the claim. For an authorized new request, store the
   complete original business decision, including a rejection such as a late or below-minimum
   bid. Acceptance also writes the bid, leader and price, any extension and required audit and
   intent. Expose one database command for the whole operation and no direct claim DML. Every
   successful commit through that command completes the owned claim. An error rolls the claim
   and effects back together.
3. Zero returned rows takes the replay path. A **subsequent** Read Committed statement reads
   the committed request and checks present access to its original resource before comparing
   the supplied payload. A matching retry returns the original decision, a changed payload
   conflicts, and denied access reveals neither. Auction eligibility loss alone leaves an
   active bidder's read access to their own retained decision intact. A replay with current
   access can obtain a separate fresh lot snapshot. Replay takes no auction decision lock.
4. A rolled-back first attempt lets a waiting insert become the owner. A lost commit
   acknowledgement or exhausted wait budget leaves the outcome unresolved to the caller.
   Retry with the same key within the request policy. Use transaction-local lock timeouts
   inside an overall deadline and roll back before replying on a timeout. Retain committed
   decisions and comparison data without expiry.

A same-key retry can still wait while the winning request waits for an auction. A bidder
holding a shared account lock can also delay suspension. Measure both waits alongside bid
latency and close progress. This order avoids holding a second auction during key contention.
[Read Committed and ON CONFLICT](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) ·
[Accepted replay access rules](decisions.md#bid-replay-access---2026-12-03)

##### Recovery and reconciliation

Each installation needs a PostgreSQL base backup and an unbroken archive of write-ahead log
(WAL) segments through the selected recovery point. Keep exact backup object versions and hashes
in a catalogue protected from the backup writer. Restore with separate credentials in isolation.
An archive interval alone cannot bound loss. Compare acknowledged synthetic commits with restored
rows, and measure replay, dependency recovery and technical checks in a timed replacement rehearsal.
Include key availability, access to historical proof versions and the ability to fence all old
writers. The operator and client must agree retention, support coverage and authority to resume.
[PostgreSQL continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html)



1. Fence the old API and workers. Record the incident, recovery point and suspected loss window.
2. Restore the database and verify access, audit and exact proof versions and keys. Append-only
   runtime grants do not protect history from privileged administrators or restore gaps.
3. Reconcile bids, sales, invoices, external payments, settlements and sent-message claims.
   Hold ambiguous email for follow-up. Never silently recreate bids or assume a missing send
   record means the message was unsent.
4. Keep affected work suspended where an outcome is uncertain. Record the authorized client's
   resumption or exception decision before restarting affected work. The accepted targets of
   15 minutes of committed data loss and four hours to technical restoration require a rehearsal.

##### First physical slice — protected registration read

Build this slice on the shared account boundary. Seed bidder accounts, verified identity
mappings and registrations with synthetic fixtures. Future staff accounts and bidder
profiles can reference the account ID. Cognito staff and bidder pools stay separate. Real
provisioning, identity linking and recovery remain separate design work.
[Accepted first-slice decisions](identity-and-proof.md#identity-boundary-and-protected-registration-read)

###### Candidate tables and keys

Run this candidate table DDL as the schema owner in a disposable database for review. The
migration login and runtime login are provisioned separately.

```sql
CREATE SCHEMA auction_app;

CREATE TABLE auction_app.account (
  id uuid PRIMARY KEY,
  is_active boolean NOT NULL
);

CREATE TABLE auction_app.account_identity (
  provider text COLLATE "C" NOT NULL CHECK (provider = 'cognito'),
  pool text COLLATE "C" NOT NULL CHECK (pool ~ '[^[:space:]]'),
  subject text COLLATE "C" NOT NULL CHECK (subject ~ '[^[:space:]]'),
  account_id uuid NOT NULL REFERENCES auction_app.account(id),
  PRIMARY KEY (provider, pool, subject)
);

CREATE INDEX account_identity_account_id_idx ON auction_app.account_identity (account_id);

CREATE TABLE auction_app.auction (
  id uuid PRIMARY KEY
);

CREATE TABLE auction_app.registration (
  id uuid PRIMARY KEY,
  bidder_account_id uuid NOT NULL REFERENCES auction_app.account(id),
  auction_id uuid NOT NULL REFERENCES auction_app.auction(id),
  review_status text NOT NULL CHECK (review_status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  missing_requirements text[],
  next_action text,
  UNIQUE (bidder_account_id, auction_id),
  CHECK (
    CASE WHEN review_status = 'rejected'
      THEN rejection_reason IS NOT NULL AND rejection_reason ~ '[^[:space:]]'
      ELSE rejection_reason IS NULL
    END
  )
);

CREATE INDEX registration_auction_id_idx ON auction_app.registration (auction_id);
```

The identity primary key supports exact tuple lookup. The separate `account_id` index supports
reverse lookups from the account and referential checks on the account side. The `auction_id`
index supports the later auction-side registration queue and referential checks. The unique
bidder/auction index starts with bidder account ID. [PostgreSQL foreign-key and index guidance](https://www.postgresql.org/docs/18/ddl-constraints.html#DDL-CONSTRAINTS-FK) · [Multicolumn indexes](https://www.postgresql.org/docs/18/indexes-multicolumn.html)

Use stable UUIDs and non-cascading foreign keys. Each synthetic bidder fixture has one tuple from
the configured bidder pool. Store the verified issuer as `pool`. The auction fixture supplies the
referenced auction. Later auction slices add lifecycle and catalogue fields. The owner foreign
key requires an existing account. Fixture provisioning and future registration commands enforce
the bidder-pool boundary. Registration resubmission
continues to use the same ID, with history introduced in its own slice. The optional response
fields are supplied by fixtures.

###### Database interface

A non-login owner owns the schema and tables. A separate migration login assumes it for
controlled DDL. Use a dedicated `bidder_read` runtime login with schema usage, the explicit
column grants below and no table-wide grants. Keep it outside protected-table ownership,
superuser and `BYPASSRLS` authority, including through role membership or indirect execution.
Review `PUBLIC`, schema creation, view and function paths. Use a separate test-only fixture
identity with explicit policies and grants for inserts and suspension in a disposable database.
[PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) ·
[PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html)

```sql
ALTER TABLE auction_app.account_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account_identity FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.account FORCE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_app.registration FORCE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA auction_app TO bidder_read;
GRANT SELECT (provider, pool, subject, account_id)
  ON auction_app.account_identity TO bidder_read;
GRANT SELECT (id, is_active) ON auction_app.account TO bidder_read;
GRANT SELECT (
  id, bidder_account_id, review_status, rejection_reason, missing_requirements, next_action
) ON auction_app.registration TO bidder_read;

CREATE POLICY identity_for_context ON auction_app.account_identity
  FOR SELECT TO bidder_read
  USING (
    provider = NULLIF(pg_catalog.current_setting('auctionpro.provider', true), '')
    AND pool = NULLIF(pg_catalog.current_setting('auctionpro.pool', true), '')
    AND subject = NULLIF(pg_catalog.current_setting('auctionpro.subject', true), '')
  );

CREATE POLICY active_account_for_context ON auction_app.account
  FOR SELECT TO bidder_read
  USING (
    is_active
    AND EXISTS (
      SELECT 1
      FROM auction_app.account_identity AS mapped_identity
      WHERE mapped_identity.account_id = account.id
    )
  );

CREATE POLICY registration_for_owner ON auction_app.registration
  FOR SELECT TO bidder_read
  USING (
    EXISTS (
      SELECT 1
      FROM auction_app.account AS active_account
      WHERE active_account.id = registration.bidder_account_id
    )
  );
```

The dependency is registration → active account → matching identity tuple. The policy
subqueries run with caller rights and their referenced columns have explicit grants. The
inventory deliberately grants policy keys and the activity column for direct selection, so
correctness does not depend on subtle distinctions between same-table policy references and
subquery columns. The asserted identity's mapping is visible even when the account is
suspended. A suspended account and its registrations are filtered out. The `auction` table
and `registration.auction_id` have no read grant, and the runtime has no write grant.
[PostgreSQL CREATE POLICY](https://www.postgresql.org/docs/current/sql-createpolicy.html)

The parameterized API query projects only bidder-facing fields. A runtime session with arbitrary
SQL authority can assert a different valid tuple. RLS still protects ordinary queries that omit
the ownership predicate. A join-only design with the same column grants would let any query under
that role read those columns across all registrations. Keep invoker RLS and review the exact
grants in the SQL above as part of the migration. [Accepted database and authorization contract](#database-and-authorization-contract) · [PostgreSQL row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

A single `app.account_id` setting would first need a narrow, separately reviewed PostgreSQL lookup
to resolve the verified tuple to an active account, with explicit privileges and an ordinary denial
on no match. A policy using that setting must still check current activity with registration
ownership in the read snapshot. If a UUID cast is used, normalize absent or empty context to SQL
`NULL` so it filters rows. A malformed value reaching the cast causes a database error reported
as a service error. This alternative adds a lookup and an authorization seam to the first slice.

###### Request and transaction

1. For the proposed `GET /registrations/{registrationId}` route, verify the Cognito access token
   signature, issuer, expiry, token use and allowed bidder app client. Derive the provider, issuer
   and subject from the verified claims and trusted configuration. Return 401 for invalid or
   missing credentials, including staff-pool and ID tokens. Return a service error when necessary
   signing keys are unavailable. The request supplies only the registration identifier for the
   lookup. Treat a malformed identifier as a missing registration after authentication.
2. Use one pooled connection. Runtime code changes database configuration only inside a transaction
   with `SET LOCAL` or its equivalent. The candidate verifies that all three identity settings
   are absent or empty before the transaction and discards a contaminated connection. The
   database reviewer may approve removing the per-request pre-check if the actual wrapper and
   pool can establish and verify an equivalent clean baseline. Do not rely on a pool reset query
   between transactions. [PostgreSQL SET](https://www.postgresql.org/docs/18/sql-set.html) · [PgBouncer reset behavior](https://www.pgbouncer.org/config.html#server_reset_query)

   Begin a `READ COMMITTED READ ONLY` transaction and set all three verified values with parameterized
   `pg_catalog.set_config(name, value, true)`. Run the following parameterized query in the same
   transaction on the same connection. [PostgreSQL configuration functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET)

   ```sql
   SELECT review_status, rejection_reason, missing_requirements, next_action
   FROM auction_app.registration
   WHERE id = $1::uuid;
   ```

3. Commit or roll back before reuse. Discard the connection if cleanup cannot be confirmed.
   Transaction-local settings restore the previous session value, which is why a clean baseline
   matters. The lookup and policy checks use one statement snapshot. A suspension committed before
   the snapshot takes effect immediately for this lookup. A read already in progress may finish.
   [PostgreSQL SET](https://www.postgresql.org/docs/current/sql-set.html) ·
   [Read Committed](https://www.postgresql.org/docs/current/transaction-iso.html)
4. Return the same 404 for an inactive or unmapped identity and a missing or other-owned
   registration. Treat database failures as service errors. For a visible registration return `status` and only supplied optional fields
   `rejectionReason`, `missingRequirements` and `nextAction`. Omit NULL fields. An empty
   requirements array represents a supplied empty list. Keep policy keys and private information
   out of response and logs. The accepted five-minute logout/revocation bound remains an
   implementation and deployed verification gate. The practical default is short-lived access
   tokens, local validation and refresh-token revocation on logout. Exercise actual Cognito and
   applicable browser-session behavior separately.

###### Required evidence for the slice

Select and pin the server version, then run the candidate and actual migrations with synthetic
data in a disposable instance. Record the exact roles, grants, commands and results. The proposal
has had a documentation review. Live SQL and role behavior still need verification.

- **Constraints and API.** Provision two bidders in the same auction and one of them in another
  auction. Exercise both own reads and the shared 404 for other-owned, missing, unmapped and
  inactive cases. Exercise invalid and wrong-pool tokens, same subject in different pools,
  signing-key failure, duplicate tuples, blank tuple parts, orphaned FKs and duplicate
  bidder-account/auction pairs.
- **Effective privileges.** Through the intended parameterized operation verify the returned
  fields and ownership. As the actual runtime login, verify direct policy-column reads only
  on visible rows and denial for `registration.auction_id`, direct writes, unrelated functions
  and role switching. Exercise absent, empty and unmatched context. Revoke a cross-relation
  dependency grant in the fixture and demonstrate a permission error. Confirm the accepted
  arbitrary-SQL context limitation with synthetic identities.
- **Pool and snapshots.** Reuse a physical connection after commit, rollback, failure,
  cancellation and timeout. Verify denial before setting the next context and disposal after
  contamination or uncertain cleanup. Force suspension before one read snapshot and during
  another. Check local token behavior and exercise the real Cognito and browser path separately
  under the deployed verification rules.

##### Review gates and pending decisions

| Before | Review and required evidence |
| --- | --- |
| Protected read migration | The database reviewer confirms the directly readable policy columns and shared account keys against the approved direction. Review the migration SQL and role manifest, then require the tests above against the pinned server version before accepting the slice. |
| Bid, proof and closing writers | The auction reviewer and engineer finish the proxy rules and verify the actual lock graph. Force same-key requests for two auctions with a third bidder making progress in the second auction while a duplicate waits. Cover commit, rollback, payload conflict, lost response, access denial, revocation, exact-deadline behavior, one bidder using two independent auction limits, concurrent limit reductions, extension versus close, duplicate workers and restart. Use the same group lookup for one-member and shared groups in bid, HTTP read and close. Compare effective deadlines with the implicit registration cutoff. Exercise proof finalize immediately before, at and after cutoff, against a last-lot transition in both orders, and before cutoff with commit afterward. Verify late recovery, digest or version mismatch and preservation of the current proof after a failed replacement. Confirm the boundary rule and failure/retry outcomes with the owner. |
| Capacity acceptance | The operator supplies largest close group, total lots and groups, expected concurrent auctions, bid/retry bursts and close bursts. Agree numeric limits for p99 lock wait and bid decision latency, suspension delay and oldest overdue lot. Use representative synthetic counts and separate sessions. Measure group-row writes, due-query plans and scans, queueing and progress while a second auction stays busy. The group-based model is recommended on invariant and write cost grounds. Capacity remains unverified. |
| Sale, invoice and settlement | Owner and finance ratify the frozen sale facts and formula. Confirm zero-total invoice eligibility. Verify sale mutation grants, complete invoice issuance, rounding, signed balances and refunds. Keep the auction lock on invoice issue unless the review proves a fixed lot set for issuance, immutable terminal outcomes and immutable sales, including the effect of permitted exceptions. Cover pre-opening additions and issue racing the last close. Force overlapping allocations, multi-invoice order and refunds versus finalization in both orders, including an invoice-holding refund inserting a follow-up while finalization holds the draft and waits on the invoice. Force the allocation flag change against the follow-up FK. Prove foreign-key and uniqueness waits and the absence of an invoice-to-draft edge before authorizing the settlement writer and reconsidering its lot locks. |
| SSE freshness | Owner decides whether to retain the accepted evidence requirement or approve the invalidation-only candidate and its stalled-dispatch UX trade-off. Verify the chosen contract with snapshot races, duplicates, stale responses, missed hints, restart, queue overflow, stalled dispatch, reconnect, authorization changes and browser resume. Measure commit to display and applicable detection and recovery bounds through the actual browser and proxy under representative load. |
| Release safeguards | Verify proof access, audit tamper-resistance, outbox failure and SSE freshness recovery, and rehearse restore and writer fencing. Record local and deployed evidence separately. |

The next engineering review is the shared-account protected read, including the exact DDL,
effective privileges and pool behavior. The owner can decide the SSE freshness trade-off and
proof cutoff rule separately. The writer reviews own the remaining lock and sale contracts.
Backend implementation, migration and concurrency tests, capacity verification and release
acceptance remain pending.

#### Database and authorization contract

PostgreSQL is the durable source of auction truth. The database is being rebuilt. A local
protected-registration-read slice now has a role manifest, migration, RLS policies and synthetic
verification; the wider schema and deployed configuration remain unimplemented or unverified.

The draft-lot slice uses narrow active-staff database functions, forced RLS, an auction-row lock
for lot writes, sequential per-auction numbers, versioned edits and transactional actor-attributed
audit. Its [interface](../../apps/api/src/lots/README.md) and
[local evidence](../evidence/draft-auction-lots/local-verification.md) describe the verified scope;
they do not establish the pending bid and close lock protocol or release audit tamper resistance.

Apply the [identity and protected-read contract](identity-and-proof.md#identity-boundary-and-protected-registration-read)
to database access. Validate trusted hosts without using a host to select a business.

Design protected tables, keys, referential integrity, policies, grants and function ownership
as a unit. Runtime roles must not own protected tables, have superuser or RLS-bypass privileges,
or inherit equivalent authority. Use narrow worker permissions and transaction-local context;
verify context resets on both commit and rollback. Review and test effective privileges, including
indirect calls, role memberships, function owners and direct database access.

The [protected registration read](identity-and-proof.md#identity-boundary-and-protected-registration-read) and
[auction publication](frontend-and-api.md#auction-publication) sections describe the local slices. Their
[verification records](../Verification.md) identify the tests and remaining deployment gates.
Transactional PostgreSQL audit alone does not establish the release's full tamper-resistance
requirement.

Protect proof documents in private, encrypted installation-scoped storage. Validate uploads,
restrict access to the owning bidder and active staff, use short-lived access and audit required access.
Do not place proof contents, private links, tokens or secrets in logs. Preserve consequential audit
history and apply role-specific projections and redaction to all access paths.

The [product spec](../../specs/001-first-release/spec.md) and [decisions](decisions.md#product-and-architecture-decisions) describe accepted outcomes and unresolved review.
Design the schema and privilege manifest incrementally; use synthetic data and disposable databases
for verification in an approved isolated environment. The earlier implementation and its evidence are available in Git history.

See the [accepted critique interview decisions](decisions.md#architecture-critique-interview-decisions---2026-11-30)
for additional product and design requirements; detailed implementation and verification remain open.

The approved first-release logical design and staged physical review are detailed in the
[database design](#auctionpro-first-release-database-design); its decisions and open questions remain
applicable to each selected slice.

#### Transaction schema, locks and privileges

The owner accepted [issue #9](https://github.com/amir-candido/auction-pro-si/issues/9) as a
completed design review with blockers. Its schema, interfaces and lock order are candidates for
review, not an approved protocol or evidence of implemented controls. Apply later accepted identity,
authorization and database decisions to the relevant slice; completing this review did not approve
dependent implementation. Reconcile schedule and access interactions before protocol approval.

The review identified these logical records and invariants for the bid and close design; they do
not prescribe a final physical schema or direct table access:

- Preserve a stable principal binding to verified provider, pool and subject; auction and lot
  identities; and registrations unique to a bidder and auction. References must preserve the
  auction and registration relationship, including a lot's membership in a group in the same auction.
- Each visible lot needs one effective deadline and extension counter, on the lot or its shared
  group as appropriate. Mode, membership and lifecycle rules need enforcement beyond composite
  foreign keys. Current registration eligibility and leading/won counts must be checked under the
  reviewed transaction protocol.
- A retained bid request is unique by bidder and request key and stores the canonical lot, maximum
  in integer CAD cents and original decision. Enforce that an incomplete claim cannot commit,
  including on privileged-function errors and direct paths. Accepted bid identity and order, price,
  leader, counts and at most one terminal outcome per lot require consistent constraints and atomic
  transitions. The exact proxy calculation and physical constraints remain to be designed.
- Audit, notification and refresh intents need stable logical effect identities at the transition
  and recipient/channel granularity where applicable. Commit required effects with the business
  change and dispatch afterward; a sequence alone proves neither semantic uniqueness nor commit
  order. Email and SSE dispatch are outside business transactions.
- A proposed server-maintained schedule revision covers inputs and edits that can change a
  regeneration result, including membership and manual edits. Under the auction lock, compare the
  preview's base revision, revalidate, apply and increment atomically. Define preview binding and
  the full invalidation set; a revision is concurrency control, not authorization.

Store deadlines and decision times as unambiguous instants with consistent database precision;
choose precision and input rounding and test equality at stored precision. Sample decision time
once after locks and fresh reads. The schedule rules above govern extension and postponement.

##### Candidate lock order and writer inventory

The review's candidate uses READ COMMITTED and fresh statements, a principal lock `P`, a bid
request-key claim `K` and an auction lock `A`. It proposed `P FOR SHARE` for protected actions,
ordered principal locks in the strongest required mode for global access changes, and
`A FOR NO KEY UPDATE`, held until transaction end. Subsequent group, lot and registration writes
follow the auction lock in that class order and ascending immutable ID order. These modes and
edges require review against actual SQL and later decisions; they are not a proven lock graph.

| Writer | Candidate ordering and boundary |
| --- | --- |
| Bid or replay | `P → K`; a new bid then takes `A`, rereads decision state and commits the decision and effects. A conflicting replay uses a fresh authorized read of the original resource without taking `A`. |
| Close worker | `A → group/lot/registration → outcome and effects`, one lot per transaction; selection is advisory and state and deadline are reread. |
| Withdrawal, postponement, schedule, publication or start change | Actor `P → A → affected group/lot and effects`; recheck current state, permissions and applicable deadline. |
| Registration, terms, proof review, limit or auction eligibility | Actor `P → A → registration and effects`; review any target-principal policy or lock dependency. Document transfer stays outside the transaction. |
| Global account change | Lock actor and target principals in immutable-ID order, strongest mode first, then change status and audit; the candidate does not take an auction lock. |
| Creation, provisioning, repair and migration | Use separately reviewed paths and inventory their writes and authority. Drain writers and check invariants when migrating decision state. |
| Financial and exceptional actions | Their contracts remain separate; any writer of bid decision state must join the reviewed graph. |

The intended edges are `P → K → A → children → effects`, `P → A → children → effects`, and
ordered principal locks followed by role or audit work; workers begin at `A`. An auction-lock
holder must not acquire a conflicting request-key or principal lock in reverse order. Inspect
foreign-key checks and referenced-key changes, unique-index conflicts, cascades, policy functions,
triggers, deferred constraints, audit and outbox effects, and error and retry paths. Compatible
key-share checks on immutable keys do not by themselves prove the complete graph.

##### Identity and effective authority

The API verifies Cognito identity and the database determines current local permissions and
ownership. Bind the verified provider, pool and subject to transaction-local context on the same
connection used for protected work. `SET LOCAL` limits context lifetime; it does not itself prove
who is allowed to assert that identity. The trusted application/database boundary, SQL-capable
role threat model, provisioning and binding recovery require explicit review. An unverified
subject must not attach to an existing principal or rebind historical identity.

Review actual login and execution roles, memberships, `PUBLIC` grants, table ownership, RLS,
function owners, search paths and nested calls together. Runtime roles must not own protected
tables or bypass RLS. A security-definer function can execute with an owner's authority; neither
the existence of a function nor FORCE RLS alone proves correct identity binding or constraints on
all privileged roles. Locking reads also have privilege and RLS implications: verify that the
actual role can perform required locks without gaining unintended writes. Closing workers need
only narrow candidate and one-lot closing interfaces, with no broad private-data access.

Set context inside each transaction and verify that connection reuse after commit, rollback,
error, timeout, cancellation or abandonment cannot expose a previous identity. Review absent or
malformed context and direct and indirect access using actual effective privileges. Global
revocation coordination and auction-specific access predicates must preserve the replay rules;
bidding ineligibility alone does not remove access to an owner's historical decision.

##### Review and verification requirements

Before approving the complete protocol or dependent implementation, review actual schema, SQL,
constraints, roles, function owners and every participating writer and implicit lock; demonstrate
that failure and retry paths do not create unsafe reverse edges. Specify complete-request
enforcement, worker snapshot materialization, preview revision binding, timestamp precision and
logical effect uniqueness. Later identity and staff decisions must be reconciled with the concrete
interfaces; do not assume the original review's open inputs remain unresolved or are automatically
satisfied.

Use synthetic data, actual runtime roles and independent PostgreSQL sessions to exercise bid and
close in both orders, extension, postponement, withdrawal, group caps and equality, competing bids
and cross-lot limits. Force global and auction-specific revocation against bid and replay, including
a bid waiting for the auction lock while suspension waits for the principal. Check request-key
conflicts, changed payloads, rollback, timeouts and unknown commits; worker overlap and restart;
stale previews; and exact state, counts, audit and intent effects. Test identity binding, RLS,
direct and indirect access, alternate search paths and context reset on reused connections.

Agree representative bid rates, closing bursts, concurrent auctions, worker cadence and concurrency,
test duration, decision and lock-wait latency and oldest-overdue ceilings with the operator. Measure
revocation latency, worker pass duration and snapshot resource use. The issue #9 review ran no
PostgreSQL, security, concurrency, worker or capacity tests and established no throughput,
starvation-free progress or latency guarantee.


