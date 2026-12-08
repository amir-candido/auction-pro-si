# Current handoff

## Current objective and authorization

The owner selected incremental consolidation into [Architecture.md](docs/architecture/Architecture.md),
organized by component. Its initial component sections incorporate the issue #4 bid replay and
closing-worker review; review other sources one at a time when selected. Existing source documents
remain in place during this pass.
The issue #8 staggered-schedule review has also been incorporated and its links redirected. Staff
may edit an auction's time zone after publication.
The issue #9 transaction schema, lock and privilege review is incorporated in the database section
and its links are redirected. Its candidate protocol and verification blockers retain their status.

The former draft folders have been reconciled into story context, shared work and evidence; the
[reconciliation map](docs/evidence/cross-cutting/draft-folder-reconciliation-2026-12-08.md) preserves their paths.

The owner accepted story-oriented organization on 2026-12-08. [Story routers](issues/README.md)
link product outcomes to implementation context and reviewed evidence; reconcile the selected
story and its tracker issues before implementation. GitHub was unreachable during organization,
so tracker titles, links and status remain to be checked. No new implementation is authorized.

The owner reports the publication browser journey verified. The detailed exercise record, commands
and verification scope have not yet been supplied; deployed verification and release acceptance
remain separate.


The owner accepted and requested the staff publication architecture proposal. Session and
publication-client extraction and editing workflow improvements are implemented in the working
tree; [task and coverage limits](docs/evidence/staff-publication-architecture/working-record/README.md) and
[verification](docs/evidence/staff-publication-architecture/verification.md) record the result.
The owner reports that the publication browser journey was verified; detailed exercise evidence
remains to be recorded.

The owner accepted the publication HTTP contract direction and authorized implementation. The
explicit projections, shared wire types, full-replacement validation, client update and HTTP
contract are locally verified in the working tree; see the [task](docs/evidence/publication-api-contract/working-record/README.md)
and [evidence](docs/evidence/publication-api-contract/verification.md). Coordinate any independently deployed consumers before rollout; deployed verification remains separate.

The owner accepted the publication database maintainability proposal. Its contract, generated schema reference, drift check and targeted tests are locally verified; the [local task](docs/evidence/publication-database-maintainability/working-record/README.md) and [verification record](docs/evidence/publication-database-maintainability/verification.md) record details and limits. Select the next capability; deployed verification remains separate.

The owner approved the [API code architecture direction](docs/architecture/code-architecture.md)
and the focused API refactor. Shared authentication and protected transactions, publication queries,
and startup checks are organized accordingly.

The owner directed that staff can edit an auction after creation, including after publication,
and requested the implementation without further discussion of downstream participation effects.
This supersedes the previous fixed-after-publication direction. Migration 004 and the staff form
implement this for the current auction fields; catalogue and schedule capabilities remain separate.

On 2026-12-07 the owner selected two account types: active staff have all staff privileges and bidders access their own permitted records. Individual authentication, account activity, bidder ownership and attributable audit remain required. Continue the authorized auction-publication slice using this model.

The owner accepted the draft-and-publish plan and authorized implementation on 2026-12-07. The
first slice is the staff and public publication journey; lots and scheduling remain separate.
The owner reaffirmed local implementation authorization and the single staff role. The
[implementation investigation](docs/evidence/create-and-publish-an-auction/working-record/03-implementation-review.md#local-implementation-investigation---2026-12-07)
records the implemented staff and public boundaries. API and database checks pass with synthetic
data. The [local verification record](docs/evidence/create-and-publish-an-auction/local-verification-2026-12-07.md)
records the earlier unavailable browser-control host. The owner subsequently reported the browser
journey verified; details of that exercise remain to be recorded. Deployed Cognito, proxy and audit
acceptance remain separate.
The [implementation review](docs/evidence/create-and-publish-an-auction/working-record/03-implementation-review.md)
records the owner's selection of transactional PostgreSQL audit for the local slice. The owner previously selected refinement of draft and publish an auction as the next capability. In the current
interview, the owner agreed that an auction may be published without lots, that publication requires
a title, future bidding start, named time zone, terms, CAD, buyer premium and an explicit deposit
requirement, and that the first usable slice should include staff and public screens. The owner
confirmed this direction and requested the existing Cloudscape installation for the staff screen.
The [local publication spec](docs/evidence/create-and-publish-an-auction/working-record/01-publication-spec.md) and
[issue breakdown](docs/evidence/create-and-publish-an-auction/working-record/02-issue-breakdown.md) are accepted as the implementation direction.
Tracker publication has not been requested.
The project is restarting its Express API and database while retaining the bidder and staff web
previews. A protected registration read is implemented and locally tested. The owner approved the first-release database
proposal and identified implementation as the next phase. Use synthetic data and retain the
safeguards and scope in [AGENTS.md](AGENTS.md).

## Current work

The owner selected a whole-database logical design with incrementally reviewed physical slices
and business logic in PostgreSQL. The owner approved the [first-release design v0.6](docs/evidence/database-schema-design/design/01-first-release-logical-design.md)
on 2026-12-06, including its staged reviews and open decisions. The first slice uses shared accounts, invoker RLS,
explicit grants and two lookup indexes. Invoice issue retains the auction lock pending proof
that the complete sale set cannot change. The owner still needs to confirm the proof finalize
cutoff rule and decide whether to replace the accepted SSE freshness evidence with simpler
invalidation and snapshot recovery. Ratify the sale contract before finalizing the closing and
finance interfaces.

The owner authorized local implementation of the [protected registration read](docs/evidence/database-schema-design/design/01-first-release-logical-design.md#first-physical-slice--protected-registration-read)
and selected an API layout organized by product capabilities, including bidding and closing as
those capabilities are implemented. A disposable PostgreSQL 16 container is configured in
`compose.yaml`; see [local PostgreSQL](docs/local-postgres.md). The server is healthy locally.
The role manifest, migration, Express startup, Cognito key resolver and synthetic tests are under
`apps/api/`. [Local verification](docs/evidence/protected-registration-read/local-verification-2026-12-06.md)
records the working-tree results and deployment gates. The deployment PostgreSQL version and
actual provisioning, Cognito, proxy and logout verification remain outstanding. The next action
is to select the next task. Deployed verification
is user-operated and separately authorized. The owner confirmed
[one stable registration per bidder and auction](docs/architecture/decisions.md#registration-identity---2026-12-06),
with each resubmission and prior decision retained against it. Publication and deployed
verification remain separate decisions.

The owner requested a self-contained critique-ready revision of the local [protected registration
read issue draft](issues/shared/protected-registration-read/README.md). Independent critique is
reconciled there: a row-local alternative needs owner review before replacing the accepted account
and identity direction, while effective-privilege and connection-cleanup safeguards remain. The
revised draft remains unpublished. The approved database proposal supplies the direction for
the locally tested first implementation slice.

The owner approved the [issue #20 manual SES follow-up design direction](docs/evidence/020-ses-failure-follow-up/manual-ses-follow-up-proposal.md) after critique. The live issue was read and its [acceptance criteria mapped](docs/evidence/020-ses-failure-follow-up/issue-acceptance-reconciliation.md); it remains open. The owner deferred the limited mailbox experiment and associated deployed verification; do not resume automatically. Synthetic verification, staff and correlation paths, owner-selected operating controls and separately authorized user-operated AWS checks remain outstanding. The owner may select the next work. No implementation or deployed verification is authorized.

The owner accepted the [issue #19 recovery and first-client acceptance proposal](docs/evidence/019-recovery-acceptance-review/recovery-acceptance-proposal.md) on 5 December 2026 after independent critique, with its open decisions and verification gates. The live issue was reconciled and closed as a design review with capability-specific exercises proposed and [follow-ups recorded](https://github.com/amir-candido/auction-pro-si/issues/19#issuecomment-7447082017). Acceptance is not implementation, release evidence or a client commitment. The owner may select the next work; backend implementation requires separate direction.

The owner accepted the [issue #16 invoicing and payments proposal](docs/evidence/016-invoicing-payment-review/invoicing-payment-proposal.md) and the [issue #17 settlement proposal](docs/evidence/017-seller-settlement-review/seller-settlement-proposal.md) after critique. Sale-fact immutability and a verified lock graph including allocation foreign keys remain open for #17; other listed decisions and verification remain. Acceptance does not authorize backend implementation or change tracker status.

The owner selected the original 25-item first-release issue proposal for local drafting. Its
original proposals are indexed in [historical first-release proposals](docs/evidence/cross-cutting/historical-first-release-proposals.md); published reviews
have separate folders numbered to match GitHub. The [tracker reconciliation](docs/evidence/cross-cutting/first-release-proposal-reconciliation-2026-12-03.md)
identifies overlap with closed issues #3–#5. The proposal READMEs contain refined outcomes,
dependencies, acceptance criteria and testing seams. Approved design/discovery issues are
published in the [tracker](https://github.com/amir-candido/auction-pro-si/issues); their READMEs link to
the tracker. Notification follow-ups #20 and #21 are published; other implementation proposals remain unpublished and backend work requires separate direction.

The owner requested an issue-breakdown interview. The first round selected separate bid,
soft-close and closing issues with a shared safety gate; separate postponement and withdrawal;
coordinated financial reviews; and operational issues alongside their journeys. A second
round split no-win deposits, and seller payments, and assigned each
email journey its own failure visibility with shared sending and retry. The third round retained
separate, coordinated schedule and transaction reviews; requires meaningful testing seams in
implementation issue acceptance; assigns critical-path instrumentation to its introducing issue;
and selects design/discovery issues for publication first after breakdown review, with implementation
issues refined and published as decisions settle.

The fourth round selected separate SSE freshness and proof-security design issues, one initial
staff access-matrix review without blocking unrelated reviews, and one initial recovery/acceptance
design issue followed by capability-specific exercises. The fifth round selected separate identity
and authorization and notification-delivery design reviews.

The sixth round allows design issues to conclude with explicit unresolved decisions and follow-up
blockers without claiming implementation readiness. The owner approved the breakdown and a working
priority: schedule (#8), transaction protocol (#9), identity (#10), staff access (#11), freshness
(#12), proof (#13), notifications (#14), invoice/payment (#16),
settlement (#17) and recovery/acceptance (#19). This is a priority, not a chain
of blockers: schedule and transaction reviews coordinate, as do the financial reviews. The owner
selected schedule review #8; its [architecture section](docs/architecture/Architecture.md#staggered-schedules-and-soft-close) records accepted
rules, proposed scenarios and follow-up. The owner confirmed it; #8 is closed as a completed design
review and #9 records its inputs. The owner accepted [transaction review #9](docs/architecture/Architecture.md#transaction-schema-locks-and-privileges) as a completed design review with blockers; #9 is closed and identity inputs were added to #10. The identity and authorization review [#10](https://github.com/amir-candido/auction-pro-si/issues/10) used the [transaction interface findings](docs/architecture/Architecture.md#transaction-schema-locks-and-privileges). Backend work remains unauthorized. The owner confirmed the first protected slice as a bidder
reading their own registration, and accepted the API identity trust boundary and related
[first-slice decisions](docs/evidence/010-identity-authorization/first-protected-read-decisions.md).
A [concrete role, policy and privilege proposal](docs/evidence/010-identity-authorization/protected-read-design-proposal.md)
has received independent engineering critique, reconciled in the proposal, and the owner accepted
its direction and a shared 404 for inactive/unmapped identities and inaccessible registrations.
Database suspension takes effect for reads whose snapshots follow its commit. The owner agreed that
new requests using affected tokens must be denied within five minutes after Cognito confirms logout
or individual token revocation. The accepted practical default is a five-minute access-token lifetime,
local validation and refresh-token revocation on logout; verify the bound during implementation,
including browser-session handling if managed login is used. A bounded local implementation issue is
drafted. Issue #10 is closed as a completed design review with implementation and verification
follow-ups recorded. The [initial staff access matrix](docs/evidence/011-staff-access-review/initial-access-matrix.md)
records the completed initial review; #11 is closed with capability-specific follow-ups. Next is
freshness review #12. The owner accepted the practical timing direction and completion with blockers; [review evidence](docs/evidence/012-freshness-review/freshness-review.md) and the [unpublished implementation follow-up](issues/shared/show-authoritative-bidding-state-and-freshness/01-freshness-implementation.md) record the details. GitHub #12 is closed as a completed design review. The PostgreSQL notification candidate, actual timing, security, load and access behavior still require review and verification; backend implementation remains unauthorized. The proof-security review #13 is recorded below.

The owner requested a clearer outcome-oriented backlog. GitHub uses `type:design`,
`type:implementation`, and the existing `bug` label; published design reviews now identify the
feature and known implementation work they support. The [review-to-implementation map](issues/review-implementation-map.md)
distinguishes published work, local drafts and missing follow-ups. Refine and implement selected
vertical slices as decisions allow; design reviews are not a mandatory queue before implementation.
The owner chose
decision-time-plus-duration, an inclusive trigger start and preserving extension counts on ordinary
postponement. If the calculated deadline equals the current deadline, neither deadline nor count
changes; the spec and decision record reflect that decision. The schedule-generation review is complete as part of #8.
The owner also chose generation by consecutive lot count and a review-and-confirm step before
regeneration replaces deadlines or group assignments, including manual edits. Remaining lots form
a smaller final group, and the generated stagger interval must be greater than zero. Pre-opening
manual edits may give different lots or groups the same deadline; each auction has a named time
zone and staff resolve ambiguous local times before applying a schedule. Nonexistent local times
are rejected, generated intervals use elapsed time, and deadlines must remain after bidding start.
Lots added after publication need valid deadlines and shared-group membership before bidder
visibility; a pre-opening group move uses the destination group's deadline.
The owner also chose positive whole-number group sizes and configured caps (omitted means unlimited),
time-zone editing after publication, rejection of stale regeneration previews, bidder-visible
postponement reasons, and unchanged group deadline/count after a lot is withdrawn.
The owner chose positive windows/durations, the first-deadline generation rule, and visible
notice plus audit for pre-opening edits to published schedules. Schedule-change email requirements
remain for #14. No transaction or capacity checks have run.
The proposal folders remain working context; GitHub owns changing issue status and blockers.

The owner selected workflow and context management improvements. The ordered
[workflow plan](docs/dev-workflow.md#workflow-improvement-plan) records the intended approach;
numbered local issue task folders are described in the
[routing convention](docs/dev-workflow.md#story-folders-and-review-evidence). This handoff was consolidated
from its historical record. A bounded workflow trial and review have been recorded below.
The tracker reconciliation checked repository identity and the available issue records; its
[point-in-time evidence](docs/evidence/cross-cutting/handoff-reconciliation-2026-12-03.md) records
the result. The local task folders route to published issues where available; drafts remain unpublished.

The owner selected the bid replay authorization review as a workflow trial. Its
[architectural findings](docs/architecture/Architecture.md#bid-decision-replay) are recorded; no implementation is authorized. The owner accepted the two replay access
decisions in the [decision record](docs/architecture/decisions.md#bid-replay-access---2026-12-03).
The owner selected closing-worker review;
its [proposed contract](docs/architecture/Architecture.md#closing-worker-selection-and-retry)
and [combined review](docs/architecture/Architecture.md#review-and-verification-still-needed)
are recorded as proposals. The concrete schema, interface and lock-graph review is issue #9 and
coordinates with schedule review #8; no backend implementation is authorized. Issue #4
was closed as a completed design review on 2026-12-03. Implementation and capacity verification
remain outstanding.

The owner accepted the simplified [proof-security design](docs/evidence/013-proof-security-review/proof-security-proposal.md) and practical defaults. Actual scale, client-specific retention and residency, and the fit of database audit against the accepted tamper-resistant audit requirement remain verification/design follow-ups. GitHub #13 is closed as a completed design review with follow-ups recorded. No backend implementation is authorized. The owner selected notifications review #14. Its [delivery proposal](docs/evidence/014-notification-delivery-review/notification-delivery-proposal.md) was approved by the owner on 4 December 2026 after independent critique; the approval-slice decisions and verification remain open. GitHub #14 is closed as a completed design review; [#20](https://github.com/amir-candido/auction-pro-si/issues/20) tracks manual SES failure follow-up and [#21](https://github.com/amir-candido/auction-pro-si/issues/21) tracks the first approval-email and outbox slice. No backend implementation is authorized.

## Standing direction

- The owner chooses whether to resume the architecture critique interview; do not resume it
  automatically. Accepted decisions are in the [decision record](docs/architecture/decisions.md).
- Respect the owner's instruction in the [historical handoff](docs/evidence/cross-cutting/handoff-history-2026-12-03.md)
  concerning previously deferred preview work; revisit it only when the owner raises it.
- Deployed AWS operations remain user-operated by default under [AGENTS.md](AGENTS.md).

## Reference

The [first-release spec](specs/001-first-release/spec.md) and relevant
[architecture contracts](docs/architecture/Architecture.md) are authoritative for accepted product
and technical direction. The [historical handoff](docs/evidence/cross-cutting/handoff-history-2026-12-03.md)
preserves prior evidence and chronology; its old status and next actions are not current instructions.
