# First-release product specification

**Version:** 0.10, 2026-12-28

**Status:** Product owner accepted version 0.1 on 2026-11-28 and the delivery and environment decisions in version 0.2 on 2026-11-29. The owner accepted the additional critique interview decisions in version 0.3, the frontend tracer hosting decision in version 0.4 and AWS CDK as the infrastructure-as-code tool in version 0.5 on 2026-11-30. On 2026-12-02 the owner removed the cost-review requirement in version 0.6. On 2026-12-06 the owner confirmed the registration identity rule in version 0.7. On 2026-12-07 the owner selected staff and bidder accounts with all staff privileges available to active staff. Implementation, deployment and release acceptance require separate evidence. The proposed product testing seams and issue breakdown remain subject to review.

**Sources:** [vision](../../docs/Product_Vision.md), [recorded decisions](../../docs/architecture/decisions.md#product-and-architecture-decisions) and [architecture](../../docs/Architecture.md). The detailed decisions and contracts remain authoritative; this document synthesizes them.

## Problem and outcome

An auction business needs to run a complete timed online auction and explain its decisions, while each bidder can tell whether they can safely participate now. First-client acceptance covers setup, eligibility, bidding, outcomes, invoices, external payment records, seller settlement, staff exceptions and provider operations and recovery. The detailed acceptance evidence and several workflows remain open; this draft does not claim the existing extraction is ready.

Each client has a separate provider-operated installation and database. Staff and bidders use separate identities; current account status and bidder ownership determine access. PostgreSQL is the durable source of auction truth.

**Closing direction, 2026-12-28:** The owner retained hard or soft close and either an auction-wide deadline or independent lot deadlines. All lots start at the same auction closing time; later extensions may affect individual lots. Soft-close extensions use decision time plus duration. The [scheduling contract](../../docs/architecture/scheduling.md)
and [bid and close contracts](../../docs/architecture/bidding-and-closing.md) define the behavior;
configuration exists locally but the bid and closing engines are not implemented.

Each auction has one seller, inherited by its lots; the same seller may have multiple auctions with
different settings. Detailed seller and settlement contracts remain to be reconciled.

## Actors and journeys

Seller management decisions accepted on 2026-12-18: active staff maintain reusable sellers with
a required name and optional contact person, email, phone, mailing address and internal notes.
Staff can list, create and edit sellers; deletion is deferred. Draft auctions may omit or change
their seller, and new publication requires one. Existing published auctions without a seller remain
editable; assigning or changing a seller after publication awaits a reviewed follow-up. Seller
selection is searchable; staff create sellers on the Sellers page. Seller commission
is auction-specific; its detailed workflow remains separate.

1. **STORY-001.** As a staff member, I want to manage staff accounts, so that authorized people can act for the business.
2. **STORY-002.** As a staff member, I want to create a draft auction, set terms, buyer charges, deposit requirements, schedule and lots, so that bidders can understand the auction before participating.
3. **STORY-003.** As a staff member, I want to associate an auction with one reusable seller record and order lots, so that the seller's auction can be prepared and settled.
4. **STORY-004.** As a staff member, I want to set a common initial closing time and choose auction-wide or independent lot deadlines, so that bidders understand when lots close.
5. **STORY-005.** As a visitor, I want to browse published auctions, lot descriptions and photos, current bids, deadlines, terms and registration requirements, so that I can decide whether to participate. Drafts remain private.
6. **STORY-006.** As a bidder, I want to sign in, read and explicitly accept versioned terms, submit registration and any required deposit proof, so that staff can review my eligibility. No proof is requested when no deposit is required.
7. **STORY-007.** As a bidder, I want to see pending, approved or rejected status, missing requirements and my next action, so that I understand my readiness. Rejections provide a bidder-facing reason without private staff notes; I can correct and resubmit while registration is open.
8. **STORY-008.** As authorized staff, I want to review registrations and proof, record decisions and set or raise a winning-lot limit, so that eligible bidders can participate with attributable decisions.
9. **STORY-009.** As a bidder, I want to see my limit and current leading or won count, the current and next required bid, the deadline and my own history, so that I can make an informed bid.
10. **STORY-010.** As a bidder, I want to confirm and submit a bid, see an understandable decision and safely recover an uncertain result, so that retries do not accidentally create another bid. Accepted bids are binding; ordinary bidder actions can raise but not reduce a proxy maximum or retract a bid.
11. **STORY-011.** As a bidder, I want to see current leading status, outbid information and deadline extensions, so that I can respond before the effective close. Other bidders' names and contact details remain private.
12. **STORY-012.** As a staff member, I want to configure hard or soft closing, deadline scope and an optional extension cap, so that the auction closes according to its rules.
14. **STORY-014.** As staff, I want to withdraw an open lot with a recorded reason and effect on winning counts, so that it is not automatically awarded and affected bidders are notified.
15. **STORY-015.** As a bidder and staff member, I want due lots to reach a reliable sold or passed outcome, so that winners and later financial work reflect the auction result.
16. **STORY-016.** As a staff member, I want to prepare and review one draft invoice per winning bidder after all auction lots have final outcomes or are withdrawn, so that I can issue an accurate invoice with premium, separately entered taxes and charges, due date, external payment and collection instructions.
17. **STORY-017.** As a winner, I want to see my issued invoice, payments, balance and any credit or refund, so that I know what remains due. Issuance notifies me by email but does not collect payment.
18. **STORY-018.** As a staff member, I want to record multiple external buyer payments, deposit applications or returns, corrections and refunds with attributable history, so that balances and credits reflect actual external actions.
19. **STORY-019.** As a staff member, I want to see overdue invoices and deposits held for bidders without wins, so that I can follow up without automatically changing a sale or moving money.
20. **STORY-020.** As a staff member, I want to prepare settlements for selected sold lots on fully paid buyer invoices, review commission and adjustments, finalize statements and record external seller payments, so that each seller can be paid and reconciled. A seller may have multiple settlements; a lot cannot occur in more than one finalized settlement.
21. **STORY-021.** As a staff member, I want to see follow-up when a buyer payment change affects a finalized settlement, so that history is explainable and money is not silently moved.
22. **STORY-022.** As authorized staff, I want operational queues, status, relevant audit history, notification failures and restricted financial exports, so that I can act and reconcile work for the business.
23. **STORY-023.** As staff, I want operational information and opaque references, so that I can investigate auction problems.
24. **STORY-024.** As an operator, I want isolated installation resources, observable workers and a tested recovery process, so that failures can be detected and handled without undermining auction outcomes.

## Product rules and acceptance outcomes

### Preparation and eligibility

- Active staff can create, edit and publish auctions and can edit auction details after creation, including after publication. Auction terms, buyer premium, deposit requirement and time zone are editable. Changes are attributed and audited. Ordinary lot changes after bidding opens cannot change opening bids or increments.
- Before bidding starts, a published start can be postponed or an auction cancelled with reason and audit; communicate the change and notify registered bidders of cancellation. Earlier starts and cancellation after bidding opens are not ordinary edits.
- Each bidder has one stable registration per auction. Resubmission keeps the same registration ID and preserves each resubmission and prior decision against that registration. [Registration identity decision](../../docs/architecture/decisions.md#registration-identity---2026-12-06)
- Registration may continue during bidding. A configured deadline applies to new submissions and resubmissions; absent one, registration closes when the last open lot reaches its effective deadline. Staff may review timely submissions afterward; approval never reopens a closed lot. Staff may extend the deadline with attribution and visible notice.
- Staff can approve or reject registrations and set limits; changes require a reason and audit. An ordinary reduction cannot go below current leading plus won counts. Deposit proof is manually reviewed and remains distinct from a later financial payment or refund.
- Active staff have all staff privileges, including staff account administration and financial actions. Bidders can access only their own permitted records.

### Bidding, schedule and closing

- Before bidding opens, staff choose hard or soft close and a whole-auction deadline or independent lot deadlines. All lots start at the same auction closing time. A hard close never extends on a bid. Soft-close trigger window and duration are greater than zero; duration is at least the window. A configured cap is a positive whole number; an omitted cap means unlimited extensions. For an accepted bid decided at or after the window start and before the effective deadline, the candidate deadline is decision time plus duration. If the cap permits and the candidate is later, advance the unit's deadline and increment its count once; if equal, change neither. At the cap, valid bids remain possible before the deadline without further extension. Replays and rejected bids never extend.
- Soft close and whole-auction scope are the recommended initial defaults. Copy business defaults into new auctions; later changes do not alter saved auctions. A confirmed reset applies current defaults to the editor. Show bidders the rules and current applicable deadlines.
- In independent-lot scope, a later extension affects only that lot; in auction-wide scope the deadline is shared.
- If staff edit a published schedule before bidding opens, show bidders the updated deadlines and a visible change notice, and audit the staff action. Email requirements for particular changes remain to be specified.
- Each auction has a named time zone for schedule entry and display; store and compare deadlines as unambiguous instants and show the zone to staff and bidders. Staff must resolve ambiguous local times before applying the schedule; reject nonexistent local times and require a valid choice. Every lot deadline must be later than bidding start; before postponing that start into or beyond a deadline, staff must first adjust the affected schedule.
- Withdrawal does not change the shared auction deadline or extension count.
- Staff may edit the auction time zone after publication. Changes are attributed and audited.
- Bid decisions use current eligibility, permissions, ownership, limit and effective deadline inside the transaction. Decision time is captured after all decision locks and fresh state checks; it also governs extension. A decision before the deadline may commit later; closing must observe it. Explain timing and encourage early bidding.
- A committed request identity, comparison data and original result are retained without expiry. Reauthorize replay; identical retries return the original decision without repeated side effects, and changed payloads conflict. Present that decision separately from current lot state. The detailed lock protocol is under review; the agreed direction serializes auction-changing transactions on the auction row.
- A due lot with a bid becomes sold; one without becomes passed. Closing and retries are idempotent. Withdrawal and its count effects are transactional. Email is outside bid, close and withdrawal transactions; failed delivery cannot undo a business outcome and must be visible for follow-up.
- Live updates are SSE refresh hints and authoritative HTTP snapshots, not authoritative pushed state. If freshness cannot be established, mark information potentially stale and disable bidding until a fresh snapshot and renewed delivery evidence. Disable bidding across the affected view when a narrower affected scope cannot reliably be established. A bidder may see or recover the authorized decision on an already-submitted bid while new bids remain disabled. Check freshness on browser resume and immediately before a new bid; a suspended browser may not visibly update on time. The checkpoint protocol, measured bounds and testing remain open; no periodic client polling or WebSockets are authorized as the target.

### Financial outcomes

- Auctioneers select a default currency in Settings, and new auctions use that default; existing auctions retain their currency. The current implementation of auction publication is CAD-only, and applying the setting is outstanding. Use exact monetary
  arithmetic, appropriate minor-unit precision and nearest-cent rounding with half cents away from zero. Calculate and
  round buyer premium and seller commission per sold lot. Retain the inputs and line amounts needed
  to reproduce issued and finalized documents. See the
  [interview decisions](../../docs/architecture/decisions.md#architecture-critique-interview-decisions---2026-11-30)
  for the accepted proxy bidding, replay, recovery, live-update and financial details.

- The auction business collects payments externally. Set the auction-level buyer premium before publication and disclose it and the business's descriptions of taxes and charges. Staff enter applicable tax and other charges separately; the application does not determine tax law or rates. An issued invoice shows the due date, payment instructions and collection instructions or link. Email failure does not undo issuance.
- Record actual external payments even if they exceed the balance; show credit separately and do not automatically apply or refund it. Corrections and external refunds are separate entries with reasons and preserve original records. Deposits are never automatically applied or returned. Overdue status does not automatically change the recorded sale.
- Set an agreed seller commission rate before the first settlement, calculate it from the included sold lot prices, and retain the rate used for each finalized settlement. Show described positive or negative adjustments and any applicable tax separately. Provide the seller statement outside the application; sellers have no portal. Later eligible lots can be settled separately.
- Staff explicitly record additional payments or refunds and see affected settlements when later buyer-payment changes require follow-up.

### Access, operations and acceptance

- Separate installations, credentials and storage; validate trusted hosts without selecting a business by host. Cognito establishes identity; PostgreSQL determines active permissions and bidder ownership. Preserve provider/pool/subject identity, RLS, referential integrity, transaction-local context and narrow worker privileges.
- Protect private proof with encrypted installation-scoped storage, validation, restricted short-lived access and required access audit. Do not log sensitive evidence, private links, secrets or tokens. Preserve attributable, tamper-resistant business audit history and apply action-specific field restrictions, including exports and alternate paths. Owner-approved exception (2026-12-09): active staff may permanently delete a never-published draft auction and its publication audit history; referenced records must not be deleted by this action.
- Observe bid errors and latency, rejection spikes, workers, database and connection pressure, closing failures and stuck finalizing lots, email backlog and failures, proof uploads, abusive traffic and request-limit blocks. Initial recovery design targets are 15 minutes of committed data loss and four hours to technical restoration; these are unverified targets, not client commitments. Detailed procedures remain open. First-client acceptance requires reviewed end-to-end scenarios, evidence and a separate release decision; local verification alone is insufficient.

### Delivery and environments

- Establish continuous integration at the start of the restart and build delivery capability alongside product slices. The first pipeline covers the existing bidder and staff previews and runs available installation, build, lint, type and test checks as applicable. Record absent checks; do not substitute placeholder tests for meaningful verification.
- Use GitHub Actions as the starting CI/CD platform, subject to confirming repository access and runner capabilities. Proposed changes and the shared branch run applicable automated checks. Integrate small changes frequently after review and passing required checks; make failures, skips and exceptions visible. Relevant authorization, database/RLS, transaction and concurrency checks become required as their capabilities are introduced. Do not bypass critical safeguards to meet a sprint goal.
- Keep build and test commands runnable independently of CI. Document local prerequisites and reproducible checks, including disposable PostgreSQL where database behavior requires it. Identify checks that require a deployed environment or external services. CI tests use disposable databases and do not implicitly reset a shared environment.
- Define infrastructure with AWS CDK in reviewed, version-controlled infrastructure-as-code. Document exceptional manual actions and reconcile them into managed configuration. The CDK implementation, artifact format, pipeline configuration, AWS permissions and application secret delivery require design and review.
- Maintain a separate, isolated integration environment in a non-production AWS account by default. Use only reproducible synthetic data and identities, including proof and payment evidence; never copy production data or production secrets into it. Keep the environment available as useful, with documented stopping, restart and teardown procedures to manage costs. Review resource identification and cleanup before provisioning.
- Use the same essential application components, deployment mechanism, identity boundaries and security model as production where practical. Smaller capacity and other differences are allowed but must be documented. Non-production success alone does not prove production capacity, security or release readiness.
- The first deployed tracer uses S3 and CloudFront and the intended deployment mechanism to serve one existing preview, identify its deployed version and pass a safe smoke check. It demonstrates the frontend delivery path, not an operational auction system. Add the API, database, authentication and workers to the delivery process as they are designed and implemented. Require meaningful checks for the tracer without pretending unfinished auction functionality has been tested.
- Build an identifiable artifact from a known source revision and promote that same tested artifact through integration and client deployment where practical, rather than rebuilding independently. Record artifact and deployed-version identities and document any unavoidable environment-specific configuration separately.
- After the pipeline and environment design are reviewed, aim to deploy automatically to the synthetic integration environment after successful integration. Verify the expected version and available components with safe smoke checks, and make deployment and verification failures visible. A failure stops promotion and triggers a documented recovery or rollback/forward-fix procedure; exercise these procedures as components are introduced. Database changes require particular care.
- Use reviewed, short-lived, narrowly scoped pipeline credentials. Separate integration and production deployment permissions; integration automation cannot deploy client installations. Do not store long-lived AWS access keys. Client resources, credentials, access and storage retain the installation isolation requirements. Production deployments, including to a production candidate before real data, require an explicit release decision; deployed AWS operations remain user-operated by default under [AGENTS.md](../../AGENTS.md).
- Prepare production infrastructure definitions early. Create a first-client production candidate only for a concrete need, after review of the target account, resource impact, isolation, access and operational ownership. Promote the tested artifact and deployment process to that installation; do not repurpose the synthetic integration environment as production. Retain a separate synthetic environment for testing future changes after go-live.
- Integration environment reset or teardown is a deliberate operator action, with any needed evidence preserved first. Make a broken shared branch or integration environment visible, stop promotion and prioritize restoring a trustworthy verification path. Track flaky required tests as defects; do not silently disable them or treat a successful rerun as proof that the underlying issue is resolved. Any temporary change to a required check must be visible and preserve critical safeguards.
- Before first-client release, demonstrate and record evidence for a clean installation, deployment of the tested artifact, applicable database upgrade and recovery procedures, backup and restore, monitoring, security controls and reviewed end-to-end auction scenarios. Confirm the installed version, appropriate initialization or removal of synthetic data, operational access and deployment procedure. First-client release acceptance and use of real client data require a separate decision. Smoke checks, CI success or a prepared installation alone do not establish readiness.

## Testing decisions proposed for review

Use externally observable behavior at the highest practical existing seam, with direct PostgreSQL function, RLS and privilege seams where transaction and security behavior cannot be demonstrated reliably through the API alone. Existing API, database, worker and browser suites are prior art. Use synthetic data and a disposable PostgreSQL instance, real concurrent transactions and barriers for lock/deadline/revocation schedules, and reused connections for context reset. Test authorized and denied access, audit/redaction, worker privileges, idempotency and retry, bid/close/withdrawal, extensions, hard and soft close, both deadline scopes and independently extended lots. Exercise authenticated browser journeys and SSE snapshot races, failure and recovery. Financial tests must cover calculations, ownership, histories, duplicate inclusion and externally recorded payments and corrections once those workflows are specified. Verify representative load, operational failure and recovery separately; marker checks do not prove suites passed. The owner accepted the closing verification seams; other proposed seams retain their existing status.

## Open decisions and dependencies

- Exceptional auction, lot, bid, terms and schedule interventions, including cancellation after opening and material changes; their effects and notifications.
- Detailed financial reconciliation, calculations, tax and adjustment handling, and exceptional sale/payment cases.
- Complete audit event projections, proof-link lifetime and security review.
- Complete lock graph, revocation ordering, schedule interaction, capacity and near-deadline performance; detailed SSE proof and end-to-end freshness bounds.
- Provider operational recovery commitments, detailed procedures, actual acceptance scenarios and evidence. Schedule design must inform the transaction protocol early; financial workflows require further specification and review.
- Delivery and environment design: CDK implementation and resource layout, artifact format, runner capabilities, scoped IAM and trust, application secret delivery, deployment and recovery mechanisms, and detailed environment differences. Review the design and a dependency-aware issue breakdown before implementation or provisioning; the delivery decisions do not authorize AWS operations or the API/database rebuild.

## Exclusions

The first release excludes automatic payment capture and deposit verification, reserve enforcement, live webcast, floor, hybrid and sealed bidding, buy-now and offers, seller portals, SMS and WhatsApp, accounting and shipping integrations, public third-party API, AI catalogue or assistant features, Redis as auction truth, OpenSearch, ECS/Fargate, Kubernetes and shared multi-client installations. See [scope boundaries](../../AGENTS.md#product-scope-boundaries) for the complete list. No exclusion implies that a future workflow is already designed or authorized.
