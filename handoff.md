# Current handoff

The preview CI job now starts the existing synthetic PostgreSQL service before the staff suite
and removes its container afterward. The staff suite passed locally with PostgreSQL available;
the updated GitHub Actions job still needs verification. This is the next step before retrying
the protected `main` update. See [evidence](docs/evidence/preview-ci-postgres/local-verification.md).

The [scheduling](docs/architecture/scheduling.md), [bid and close](docs/architecture/bidding-and-closing.md)
and [product](specs/001-first-release/spec.md) contracts record hard or soft close, auction-wide
or independent linked units, independent staggering, and decision-time-plus-duration extensions.
Next, select a bounded implementation slice; the existing configuration does not enforce bidding
or closing. Physical database safeguards and implementation remain unverified.

On 2026-12-22, the owner reported completing the synthetic browser check of the shared-auction
soft-close form and save flow. On 2026-12-28, the owner confirmed the synthetic browser check of
resetting closing fields to current business defaults works as expected. See
[reset evidence](docs/evidence/auction-closing-default-reset/local-verification.md). Broader
closing modes require implementation and verification under the accepted contracts.

The local synthetic browser services were started on 2026-12-22 using the preserved
`auction_browser_test_8ed9ff72c6a8475aa34699553ae721fa` database. Staff web is at
`http://127.0.0.1:5173/staff/auctions`, bidder web at `http://127.0.0.1:5174/auctions`, API at
port 3000 and synthetic sign-in at port 3101. Both web pages and their API proxies returned 200;
the sign-in authorization endpoint returned 302. The harness applies current migrations at startup.

Shared-auction soft-close defaults and editable auction rules are implemented in the working tree;
the bid and close engines do not yet enforce these values. Other modes need implementation and
verification against the accepted contracts. See
[the first-slice task](issues/story-002-prepare-and-publish-an-auction/07-closing-rules.md)
and [local evidence](docs/evidence/auction-soft-close-settings/local-verification.md).

On 2026-12-22, the owner reported that the requested synthetic browser checks passed, including
auction images and defaults, lot photos and list, navigation, unsaved-change prompts, and draft
deletion. This supersedes the earlier pending-browser notes below. Deployed verification and release
acceptance remain separate.

The staff auction editor now stages featured image selection or removal with other form edits.
Saving persists the auction first, then its image; a failed image request keeps the selection for
retry. See [evidence](docs/evidence/auction-image-form/local-verification.md). Synthetic browser
verification of this workflow is next.

Regional defaults now appear under Auctions in Settings. New auction forms prefill the configured
time zone, premium, terms and collection location; existing auctions retain
their saved values. Soft-close defaults remain for the reviewed scheduling workflow. See
[evidence](docs/evidence/auction-settings-defaults/local-verification.md); synthetic browser
verification of the removal of global deposit and bid increment controls is next. Those values
are now set per auction, and previously saved global values no longer prefill new auctions.

The synthetic browser harness is running on API port 3000 and sign-in port 3101 against the
existing `auction_browser_test_8ed9ff72c6a8475aa34699553ae721fa` database. Staff web is on
`http://127.0.0.1:5173/staff/auctions` and bidder web is on `http://127.0.0.1:5174/auctions`.
Both pages and their public API proxies returned 200; the synthetic sign-in endpoint returned 302.
The existing synthetic database was preserved. The owner reported that the requested synthetic
browser checks passed; see [evidence](docs/evidence/auction-code-quality/local-verification.md).

The owner approved the auction code-quality review recommendations, one slice at a time, while
retaining the TypeScript explanations in the auction client. The bidder detail message and its
contract-shaped route test, shared image module, narrower route dependencies, deletion cleanup,
route-derived staff lot view, removal of the duplicate handled-path state, and explicit HTTP seller
field are locally implemented and checked. The bidder loading-to-empty state is covered by the
route test. The editor separation review is complete: keep the current workflow together because
extracting its form would spread shared state and operations across a broad interface. See
[evidence](docs/evidence/auction-code-quality/local-verification.md). The owner reported the
requested synthetic browser checks passed and subsequently confirmed viewing the published
synthetic Summer Lever Collection auction's detail page in the bidder browser UI.

The Auctions title now appears only on the auction list; auction creation and edit screens have
breadcrumbs above the form. Staff tests, type checking and targeted lint pass. Browser visual
verification remains open; see [evidence](docs/evidence/auction-editor-breadcrumbs/local-verification.md).

The lot-screen breadcrumbs now appear above the card in place of the Auctions title, as requested.
The staff suite, type check and targeted lint pass; browser visual verification is next. See
[evidence](docs/evidence/staff-lot-breadcrumbs/local-verification.md).

The owner requested removal of remaining Back to auction(s) links. They are removed from staff
Settings and bidder detail and error views; local checks passed. See
[evidence](docs/evidence/remove-back-to-auctions/local-verification.md). Browser verification remains open.

The owner requested breadcrumbs in place of Back to auction on the staff lot screens. The
working-tree implementation and connected staff tests cover navigation and unsaved changes;
see [evidence](docs/evidence/staff-lot-breadcrumbs/local-verification.md). Browser verification is next.

The owner reported an unnecessary discard prompt when returning from an unchanged lot editor.
The working-tree fix compares form values with their initial values; the connected staff regression
passes for unchanged, changed and restored fields. See [evidence](docs/evidence/lot-editor-unsaved-prompt/local-verification.md).
The owner can verify the behavior in the synthetic browser.

The owner approved a searchable staff lot table with 25 rows per page. It is locally implemented
with client-side pagination and currency display; see [evidence](docs/evidence/staff-lot-table/local-verification.md).
Real-browser verification is next. The existing API still loads the full lot list.

The owner successfully deleted synthetic `New Auction` in the browser, but reported an erroneous
"This auction is unavailable" message alongside success. A staff editor regression reproduced the
message; the working-tree navigation fix passes that regression. The owner should retry deletion
with another synthetic draft in the browser to verify the message is gone.

The owner approved deleting a never-published draft together with its lots, photos, registrations,
and auction and lot audit history. Migration 023 and the staff confirmation implement this in the
working tree; image files are cleaned up after commit on a best-effort basis. The reported synthetic
`New Auction` was present with three lots at the time of the earlier check. The HTTP regression first returned 409 and now passes;
the focused database/HTTP suite passed 26 tests and the updated authorization suite passed 17.
The migration 023 upgrade test preserves an existing lot. After correcting the Node/jsdom request
signal boundary in the test setup, all 24 staff tests pass. The synthetic browser harness was
restarted on the same saved database; its API and staff page return 200, and `New Auction` still
had three lots before the owner deleted it. See
[evidence](docs/evidence/delete-auction-draft/local-verification.md).

The owner moved lot photo controls into the selected lot's editor and requested bulk upload. The
staff editor now hides other lots while editing, supports selecting multiple photos, reports partial
uploads and keeps the lot version current; see [evidence](docs/evidence/draft-lot-photos/local-verification.md).
The connected synthetic staff test covers the workflow. Real-browser verification remains open.

The owner agreed to one optional featured image per auction, ordered multiple lot photos, and
starting with the auction image using local storage and an S3-ready boundary. The featured image
slice is locally implemented and verified with synthetic tests; see the
[proposal](issues/story-002-prepare-and-publish-an-auction/06-auction-images-proposal.md) and
[evidence](docs/evidence/auction-featured-image/local-verification.md). The synthetic harness was
restarted on the existing browser test database and its public auction endpoint returns 200.
Draft lot photo upload, ordering and removal are also locally implemented and verified; see
[evidence](docs/evidence/draft-lot-photos/local-verification.md). The synthetic harness was
restarted with migration 022. Real-browser verification is next. Public lot photos require the
accepted lot deadline and closing-group visibility rules, which the current lot schema does not
yet implement. An S3 adapter and reconciliation of unreferenced files remain follow-ups. The owner asked
to proceed without interrupting for ordinary command approvals; sandbox enforcement and existing
stop conditions still apply.

The owner removed seller creation from the auction management page. Staff create sellers on the
Sellers page and select existing sellers in the auction editor.

The staff preview sign-in service had stopped. On 2026-12-18 the synthetic browser harness was
restarted against `auction_browser_test_8ed9ff72c6a8475aa34699553ae721fa`; API port 3000 and
identity port 3101 are listening, its authorization endpoint redirects to the staff callback, and
the saved synthetic auction remains present. The separate `auction_browser` database with the
earlier migration checksum mismatch was preserved. The user should retry sign-in in the browser.

The owner agreed to reusable seller records with a required name and optional contact person,
email, phone, mailing address and staff notes; staff can list, create and edit sellers. Draft
auctions may omit or change a seller, publication requires one, and changing the seller after
publication is deferred. The [draft proposal](issues/story-003-assign-sellers-and-order-lots/02-seller-management-proposal.md)
contains the owner-approved ticket breakdown. Existing published auctions without sellers remain
editable; assigning a seller after publication is deferred. The tickets are published as
[#23](https://github.com/amir-candido/auction-pro-si/issues/23) and
[#24](https://github.com/amir-candido/auction-pro-si/issues/24), with #23 blocking #24.
Both are implemented and locally verified on the working tree. See [seller evidence](docs/evidence/23-manage-sellers/local-verification.md)
and [auction seller evidence](docs/evidence/24-auction-seller/local-verification.md). Real-browser
verification is next; deployed verification remains user-operated. The story router links tasks.

The owner approved required auction opening-bid and fixed-increment defaults for new lots,
individual lot overrides, unchanged existing lots when defaults change, and requiring defaults
on existing auctions before creating more lots. The [slice](issues/story-002-prepare-and-publish-an-auction/05-auction-bid-defaults.md)
is implemented with synthetic local verification; see [evidence](docs/evidence/auction-bid-defaults/local-verification.md).
Real-browser verification is next. The original synthetic browser database still has an earlier
migration 014 checksum mismatch; preserve it during separate migration recovery.

The owner reported that new-lot bid amounts were disabled. The form now permits overriding
prefilled defaults before saving, and migration 018 stores the submitted amounts. Connected
staff and database regression checks pass; the synthetic browser harness was restarted. See
the [verification record](docs/evidence/auction-bid-defaults/local-verification.md).

The owner reaffirmed one seller per auction on 2026-12-15. Lots derive their seller from the
auction; one seller may have multiple auctions with different seller-specific settings. Reconcile
the seller and settlement contracts and define those settings in the relevant follow-up.

The owner authorized draft auction lot management on 2026-12-15, including required title,
opening bid and increment, optional description, sequential numbers and later seller, ordering and
photo work. The [first slice](issues/story-002-prepare-and-publish-an-auction/04-draft-lots.md)
records acceptance and agreed test seams. The staff, HTTP and database implementation has
synthetic local evidence for creation, listing, editing, authorization, audit rollback,
concurrent allocation and stale edits, and fresh and upgrade migrations. Real-browser and
deployed verification remain open; see the [evidence](docs/evidence/draft-auction-lots/local-verification.md).
Published lot visibility and seller/settlement reconciliation remain separate.

The legacy empty-body staff auction creation request and unused staff client method are removed.
Creation requires the full details object and still creates and saves in one transaction. Local
synthetic API and staff checks pass. The owner confirmed all code is in this repository and
GitHub, with no independently deployed staff client. See
[evidence](docs/evidence/remove-empty-auction-create/local-verification.md).

The owner removed bidder-facing disconnected-preview and sample notices for local work. The bidder
app continues to use its existing simulated workflows. Bidder tests, build and targeted lint pass.

The bidder UI files and assets now live directly under `apps/bidder-web/src/`; the auctions module
remains in `src/auctions/`. The bidder build, all three bidder tests and targeted lint pass.

The bidder public auctions page now lives at `/auctions` in `src/auctions/auctions.tsx`. Its list and detail
links use that route, and `VITE_AUCTIONS_LIVE=true` selects the page at the root. The browser-facing
route test, sample catalogue tests and bidder build pass locally. The owner retained the existing
published status and API/database identifiers. Browser verification against the local API is next.

The auction database interface now directs maintainers to the current generated schema and
migration 013. The API save wrapper is named `saveAuction` for drafts and published edits; the
database function name and privileges remain unchanged. Local publication checks pass; see
[evidence](docs/evidence/auction-database-navigation/local-verification.md).

The auction editor now represents conflict recovery as one state and handles write failures in one
place. An interactive synthetic-response test covers stale-save recovery, preserving edits and
discard confirmation; see [evidence](docs/evidence/auction-conflict-recovery/local-verification.md).

The Edmonton daylight-saving test now reflects Alberta's year-round time; New York cases test the
spring gap and autumn repeated hour. Publication and published-edit database operations now share
their required-detail validation in migration 013, retaining the separate future-start check. The
staff and publication database suites pass locally; see [evidence](docs/evidence/shared-publication-validation/local-verification.md).

The auction-facing staff and API modules and shared wire types have been renamed from publication
to auctions; the staff screen and list also live in the auctions folder. Publishing remains a
named operation. HTTP and database identifiers, migrations and
environment configuration are unchanged. Builds, type checks and targeted lint pass; staff tests
pass 21 of 22 with the previously recorded daylight-saving failure. API integration verification
is pending because Docker Desktop was stopped. See
[rename evidence](docs/evidence/auction-module-rename/local-verification.md).

The owner requested persistent synthetic browser data. The harness reuses `auction_browser`,
applies migrations at startup, and Compose uses a named volume. The previous browser fixture was
backed up and restored into the persistent volume with owner approval. Its one auction was visible
through the staff API after PostgreSQL and harness restarts; browser verification remains open.
The API and Vite servers are running. An isolated harness restart test and targeted API checks pass;
see `docs/evidence/browser-persistence/local-verification.md`.

The owner requested automatic staff session refresh while keeping the five-minute access-token
limit. The staff client now refreshes and retries after a 401, coordinates concurrent refreshes,
handles rotation and revokes the refresh token on sign-out. Tokens remain in memory. The synthetic
identity provider supports the flow; the running browser harness has been restarted with the saved
synthetic fixture restored. Full browser and
deployed Cognito refresh and revocation verification remain open. See
[evidence](docs/evidence/staff-session-refresh/local-verification.md).

The owner reported 409 deleting untitled drafts. The reported draft was a synthetic registration
test fixture with a related registration, which the approved deletion contract protects. New
browser fixtures now omit those seeded auctions; a regression test passed after reproducing the
two unwanted rows. With owner approval, the two seeded auctions and their three synthetic
registrations were removed from the current fixture; other data was preserved. Browser
verification remains pending. See [evidence](docs/evidence/delete-auction-draft/local-verification.md).

The owner removed the `/publication` staff route; `/staff/auctions` is the staff entry. The
entry-routing regression passed after first failing on the legacy route. Staff typecheck, build
and targeted lint pass. The full staff suite passed 16 of 17 tests outside the sandbox; the existing
daylight-saving test still fails. Browser verification is pending.

The staff sign-in callback is now `/staff/auth/callback`; `/staff/auctions` is the staff entry.
The owner removed the legacy `/publication` entry. Update the identity provider's callback and logout URLs
before using this change there. Restarting the synthetic browser harness picks up the new callback
and now preserves its fixture; browser sign-in verification remains outstanding.
The sign-in regression first failed for the missing callback URI and passes after the change;
staff typecheck and build pass. On Node 24.22.3 the full staff suite passed 15 of 16 tests:
the existing daylight-saving test expected no occurrence for its spring-forward input but received
`2027-03-14T08:30:00.000Z`. This is an observed, uninvestigated test failure; no fix is claimed.

The owner reported "The auction service is unavailable" while deleting a draft. The synthetic
API listener was running code from before the delete route and migration. The owner authorized a
reset of the synthetic fixture; the browser harness was restarted on 2026-12-09 and reported ready
with a fresh migrated fixture. Previous synthetic auctions and settings were removed. The current
synthetic HTTP deletion test passes; sign in again, create a draft and retry deletion in the browser
before calling the reported failure verified.

The owner approved a draft-specific exception to audit retention: active staff can permanently
delete a never-published draft and its publication audit history. It is locally implemented with
confirmation, version checking and transactional referential-integrity protection. HTTP, database,
concurrency and staff checks pass; browser and deployed verification remain outstanding. See
[task](issues/story-002-prepare-and-publish-an-auction/03-delete-draft.md) and
[evidence](docs/evidence/delete-auction-draft/local-verification.md).

The staff header now displays the saved auctioneer business name after AuctionPro and updates
after saving Settings. Staff tests and checks pass; browser verification remains outstanding.

The auction editor's time zone is now a searchable drop-down, using the existing settings pattern
and preserving the selected value. Staff checks pass; browser verification remains outstanding.

The owner reported that clicking the bidding date-time fields does not show a picker. A click now
requests the browser picker when supported; the fields require a valid auction time zone. The
staff checks pass, but browser control is unavailable, so the reported defect and regression
remain unverified. Confirm the time zone and retry in the user's browser.

The owner requested date-time pickers for bidding start and close, with start above close, and
chose the auction's named time zone. Pickers and daylight-saving validation are implemented;
local tests pass. Synthetic browser verification is still needed.

The owner requested that Create auction open an unsaved form and that the first Save draft create
the auction. This is implemented with one authenticated create-and-save transaction; the legacy
empty create API was retained at that time and has since been removed (see above). Local HTTP and staff tests pass. The synthetic browser journey
and deployed verification remain outstanding; see [evidence](docs/evidence/staff-routing/local-verification.md).

The owner requested that `/staff/auctions` match the preview. Its connected list now uses a
searchable Cloudscape table and Create auction action; selecting an auction opens the existing
editor. The current API supplies status and close time but not the preview's lot and bidder
counts. Browser comparison and interactive verification remain outstanding; see
[local evidence](docs/evidence/staff-routing/local-verification.md).

The owner approved React Router paths `/staff/auctions` and `/staff/settings`, and later removed the
legacy `/publication` entry. Preserve return to the requested route after
authentication and the unsaved-changes prompt for menu and browser history navigation.
The owner confirmed browser navigation and sign-in session as test seams. Routing and sign-in
return are implemented; the sign-in regression test, staff tests, typecheck and build pass.
The browser-control host was unavailable, so menu navigation, history and discard prompts still
need synthetic browser verification. Staff deployment hosting needs a fallback to the app for
direct route requests; no deployed verification has been authorized.

## Story selection

The owner requested the preview's Bidder website settings, excluding its AI assistant controls.
The settings are stored for later public-site integration; see
[auctioneer settings](issues/shared/auctioneer-settings.md).
The owner reported an out-of-date error saving these settings. The synthetic harness was reset
with the owner's approval on 2026-12-09; retry the save before marking it verified.

The owner approved a Bidder Registrations settings tab for optional standard instructions, with
staff approval still required. Instructions are saved for a future bidder registration journey;
displaying them is a separate follow-up. See [settings](issues/shared/auctioneer-settings.md).

Staff notifications now use a shared dismissible alert that scrolls displayed messages into view.
Rendering, type checks and staff build pass; browser scrolling and dismissal remain to be verified.

The owner reported a settings validation error when saving currency. The synthetic currency-change
HTTP test passes, including the owner-supplied CDF payload. The synthetic harness was reset with
the owner's approval on 2026-12-09. Retry the save before calling the reported defect verified.

The owner changed the CAD-only direction: auctioneers can select and later change the default
currency in Settings. New auctions use the current default; existing auctions retain their currency
and amounts. Changing the default clears monetary defaults such as deposit amount and bid increment
for re-entry. Reconcile currency precision and affected auction and finance contracts before
implementation; the owner declined the proposal to support all standard currencies and requested
the Settings screen change without further reviews. The currency selection is locally implemented for two-decimal currencies. New auctions capture the current default and existing auctions retain theirs; browser and deployed verification remain outstanding.

The owner selected auctioneer settings as the current work, using the staff demo's Business tab
as the reference. Implement a persisted staff settings journey before returning to auction lots.
The Business tab's text, contact and time-zone
fields are implemented and locally verified; see [evidence](docs/evidence/auctioneer-settings/local-verification.md).
Auction defaults for buyer premium, terms, deposit, bid increment, soft-close and collection location are saved and locally verified; applying them to new auctions and lots is a follow-up. Logo upload scope is being clarified. Public display and application of defaults to new auctions
are separate; browser and deployed verification remain outstanding.
The authenticated staff application now has a left-hand Auctions and Settings menu;
the default root remains the sample-data prototype unless `VITE_STAFF_PUBLICATION_LIVE=true`.

The owner deferred [STORY-001](issues/deferred/story-001-manage-staff-accounts/README.md) after
reviewing its proposed journey, and selected [STORY-002](issues/story-002-prepare-and-publish-an-auction/README.md)
for reconciliation. Publication is locally implemented; catalogue and schedule work remain.
The auction form now includes optional description, closing time, collection location and
collection instructions, exposed on the published auction view. These fields are locally verified
through synthetic database and HTTP tests, frontend checks and builds; browser and deployed checks
remain outstanding. The closing time is not yet connected to bidding or lot closing.
The owner requested adding lots to auctions including published auctions. The later decision above
reaffirmed one seller per auction after an intervening rejection of that association. Reconcile the implications
for existing seller and settlement requirements. The owner wants staff to add and delete lots,
and selected title, description, opening bid and bid increment as the initial fields,
with Cloudscape staff screens. Reconcile deletion with bid, withdrawal and sale history and determine
how new lots acquire deadlines before bidder visibility; these decisions are needed before implementation.
The owner chose removal from the active catalogue while retaining bid, outcome and audit history;
removing an open lot with bids follows withdrawal, releases the leader and notifies affected bidders.
The accepted closing direction covers auction-wide and independent, linked and staggered deadlines.
Reconcile the remaining seller and financial decisions with the existing
sale and settlement designs before implementation; the [slice proposal](issues/story-002-prepare-and-publish-an-auction/02-lot-slice-proposal.md)
records the current review boundaries. The owner agreed that a later win may be invoiced separately,
preserving the earlier invoice and its payment history. Reconcile the previous one-invoice rule
and review sale-history behavior. No lot implementation is verified.
Agree on the next slice and breakdown before implementation. GitHub was unreachable during the
2026-12-08 reconciliation attempts, so live issue status and blockers remain unconfirmed.

## Current objective and authorization

The owner requested an architecture split. [Architecture.md](docs/Architecture.md) is now the
overview and navigation map, with detailed contracts in `docs/architecture/`. The earlier evidence
consolidation remains in place: [Verification.md](docs/Verification.md) holds detailed verification
records, and the approved [database design](docs/architecture/database.md#auctionpro-first-release-database-design)
retains its review status. Candidate designs, local results and deployed gates retain their status.
The next action is to select the next capability; no new implementation is authorized.

The owner accepted story-oriented organization on 2026-12-08. [Story routers](issues/README.md)
link product outcomes to implementation context and reviewed evidence; reconcile the selected
story and its tracker issues before implementation. GitHub was unreachable during organization,
so tracker titles, links and status remain to be checked. No new implementation is authorized.

The owner reports the publication browser journey verified. The detailed exercise record, commands
and verification scope have not yet been supplied; deployed verification and release acceptance
remain separate.


The owner accepted and requested the staff publication architecture proposal. Session and
publication-client extraction and editing workflow improvements are implemented in the working
tree; [task and coverage limits](docs/architecture/frontend-and-api.md#auction-publication) and
[verification](docs/Verification.md#staff-publication-architecture) record the result.
The owner reports that the publication browser journey was verified; detailed exercise evidence
remains to be recorded.

The owner accepted the publication HTTP contract direction and authorized implementation. The
explicit projections, shared wire types, full-replacement validation, client update and HTTP
contract are locally verified in the working tree; see the [task](docs/architecture/frontend-and-api.md#auction-publication)
and [evidence](docs/Verification.md#publication-api-contract). Coordinate any independently deployed consumers before rollout; deployed verification remains separate.

The owner accepted the publication database maintainability proposal. Its contract, generated schema reference, drift check and targeted tests are locally verified; the [local task](docs/architecture/frontend-and-api.md#auction-publication) and [verification record](docs/Verification.md#publication-database-maintainability) record details and limits. Select the next capability; deployed verification remains separate.

The owner approved the [API code architecture direction](docs/architecture/frontend-and-api.md#code-architecture)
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
[implementation investigation](docs/architecture/frontend-and-api.md#auction-publication)
records the implemented staff and public boundaries. API and database checks pass with synthetic
data. The [local verification record](docs/Verification.md#auction-publication)
records the earlier unavailable browser-control host. The owner subsequently reported the browser
journey verified; details of that exercise remain to be recorded. Deployed Cognito, proxy and audit
acceptance remain separate.
The [implementation review](docs/architecture/frontend-and-api.md#auction-publication)
records the owner's selection of transactional PostgreSQL audit for the local slice. The owner previously selected refinement of draft and publish an auction as the next capability. In the current
interview, the owner agreed that an auction may be published without lots, that publication requires
a title, future bidding start, named time zone, terms, CAD, buyer premium and an explicit deposit
requirement, and that the first usable slice should include staff and public screens. The owner
confirmed this direction and requested the existing Cloudscape installation for the staff screen.
The [local publication spec](docs/architecture/frontend-and-api.md#auction-publication) and
[issue breakdown](docs/architecture/frontend-and-api.md#auction-publication) are accepted as the implementation direction.
Tracker publication has not been requested.
The project is restarting its Express API and database while retaining the bidder and staff web
previews. A protected registration read is implemented and locally tested. The owner approved the first-release database
proposal and identified implementation as the next phase. Use synthetic data and retain the
safeguards and scope in [AGENTS.md](AGENTS.md).

## Earlier architecture consolidation

Before the later split, the owner requested a single architecture document. The database authorization, auction rules,
bid transaction, closing and live-update contracts have been moved into
[Architecture.md](docs/Architecture.md), preserving proposed and unresolved status.
Frontend delivery, code architecture and the decision record were reconciled and their source
files removed. The approved database design was consolidated there and is now in the database document.
The component summaries and reading map have been reviewed for overlap; duplicated protected-read
and freshness details now link to their contracts. A subsequent review corrected a malformed
PostgreSQL type reference. Approval and verification boundaries remain in place; the proof cutoff,
SSE alternative, sale facts and detailed transaction protocol remain open for their respective reviews.

## Current work

The owner selected a whole-database logical design with incrementally reviewed physical slices
and business logic in PostgreSQL. The owner approved the [first-release design v0.6](docs/architecture/database.md#auctionpro-first-release-database-design)
on 2026-12-06, including its staged reviews and open decisions. The first slice uses shared accounts, invoker RLS,
explicit grants and two lookup indexes. Invoice issue retains the auction lock pending proof
that the complete sale set cannot change. The owner still needs to confirm the proof finalize
cutoff rule and decide whether to replace the accepted SSE freshness evidence with simpler
invalidation and snapshot recovery. Ratify the sale contract before finalizing the closing and
finance interfaces.

The owner authorized local implementation of the [protected registration read](docs/architecture/database.md#first-physical-slice--protected-registration-read)
and selected an API layout organized by product capabilities, including bidding and closing as
those capabilities are implemented. A disposable PostgreSQL 16 container is configured in
`compose.yaml`; see [local PostgreSQL](docs/local-postgres.md). The server is healthy locally.
The role manifest, migration, Express startup, Cognito key resolver and synthetic tests are under
`apps/api/`. [Local verification](docs/Verification.md#protected-registration-read)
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

The owner approved the [issue #20 manual SES follow-up design direction](docs/architecture/notifications.md#manual-ses-failure-follow-up) after critique. The live issue was read and its [acceptance criteria mapped](docs/architecture/notifications.md#manual-ses-failure-follow-up); it remains open. The owner deferred the limited mailbox experiment and associated deployed verification; do not resume automatically. Synthetic verification, staff and correlation paths, owner-selected operating controls and separately authorized user-operated AWS checks remain outstanding. The owner may select the next work. No implementation or deployed verification is authorized.

The owner accepted the [issue #19 recovery and first-client acceptance proposal](docs/architecture/deployment-and-operations.md#recovery-and-first-client-acceptance) on 5 December 2026 after independent critique, with its open decisions and verification gates. The live issue was reconciled and closed as a design review with capability-specific exercises proposed and [follow-ups recorded](https://github.com/amir-candido/auction-pro-si/issues/19#issuecomment-7447082017). Acceptance is not implementation, release evidence or a client commitment. The owner may select the next work; backend implementation requires separate direction.

The owner accepted the [issue #16 invoicing and payments proposal](docs/architecture/finance.md#invoicing-and-external-payment-records) and the [issue #17 settlement proposal](docs/architecture/finance.md#seller-settlement) after critique. Sale-fact immutability and a verified lock graph including allocation foreign keys remain open for #17; other listed decisions and verification remain. Acceptance does not authorize backend implementation or change tracker status.

The owner selected the original 25-item first-release issue proposal for local drafting. The
[review-to-implementation map](issues/review-implementation-map.md) connects reviews and later work.
The proposal READMEs contain refined outcomes,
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
selected schedule review #8; its [architecture section](docs/architecture/scheduling.md#staggered-schedules-and-soft-close) records accepted
rules, proposed scenarios and follow-up. The owner confirmed it; #8 is closed as a completed design
review and #9 records its inputs. The owner accepted [transaction review #9](docs/architecture/database.md#transaction-schema-locks-and-privileges) as a completed design review with blockers; #9 is closed and identity inputs were added to #10. The identity and authorization review [#10](https://github.com/amir-candido/auction-pro-si/issues/10) used the [transaction interface findings](docs/architecture/database.md#transaction-schema-locks-and-privileges). Backend work remains unauthorized. The owner confirmed the first protected slice as a bidder
reading their own registration, and accepted the API identity trust boundary and related
[first-slice decisions](docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read).
The role, policy and privilege proposal received independent engineering critique, and the owner
accepted its direction and a shared 404 for inactive/unmapped identities and inaccessible
registrations; the [identity section](docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read)
records the resulting direction.
Database suspension takes effect for reads whose snapshots follow its commit. The owner agreed that
new requests using affected tokens must be denied within five minutes after Cognito confirms logout
or individual token revocation. The accepted practical default is a five-minute access-token lifetime,
local validation and refresh-token revocation on logout; verify the bound during implementation,
including browser-session handling if managed login is used. A bounded local implementation issue is
drafted. Issue #10 is closed as a completed design review with implementation and verification
follow-ups recorded. The [initial staff access matrix](docs/architecture/identity-and-proof.md#identity-boundary-and-protected-registration-read)
records the completed initial review; #11 is closed with capability-specific follow-ups. Next is
freshness review #12. The owner accepted the practical timing direction and completion with blockers; [review evidence](docs/architecture/live-updates.md#bidding-freshness) and the [unpublished implementation follow-up](issues/shared/show-authoritative-bidding-state-and-freshness/01-freshness-implementation.md) record the details. GitHub #12 is closed as a completed design review. The PostgreSQL notification candidate, actual timing, security, load and access behavior still require review and verification; backend implementation remains unauthorized. The proof-security review #13 is recorded below.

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
The tracker reconciliation checked repository identity and the available issue records at that
time. The local task folders route to published issues where available; drafts remain unpublished.

The owner selected the bid replay authorization review as a workflow trial. Its
[architectural findings](docs/architecture/bidding-and-closing.md#bid-decision-replay) are recorded; no implementation is authorized. The owner accepted the two replay access
decisions in the [decision record](docs/architecture/decisions.md#bid-replay-access---2026-12-03).
The owner selected closing-worker review;
its [proposed contract](docs/architecture/bidding-and-closing.md#closing-worker-selection-and-retry)
and [combined review](docs/architecture/bidding-and-closing.md#review-and-verification-still-needed)
are recorded as proposals. The concrete schema, interface and lock-graph review is issue #9 and
coordinates with schedule review #8; no backend implementation is authorized. Issue #4
was closed as a completed design review on 2026-12-03. Implementation and capacity verification
remain outstanding.

The owner accepted the simplified [proof-security design](docs/architecture/identity-and-proof.md#private-deposit-proof) and practical defaults. Actual scale, client-specific retention and residency, and the fit of database audit against the accepted tamper-resistant audit requirement remain verification/design follow-ups. GitHub #13 is closed as a completed design review with follow-ups recorded. No backend implementation is authorized. The owner selected notifications review #14. Its [delivery proposal](docs/architecture/notifications.md#email-and-notification-delivery) was approved by the owner on 4 December 2026 after independent critique; the approval-slice decisions and verification remain open. GitHub #14 is closed as a completed design review; [#20](https://github.com/amir-candido/auction-pro-si/issues/20) tracks manual SES failure follow-up and [#21](https://github.com/amir-candido/auction-pro-si/issues/21) tracks the first approval-email and outbox slice. No backend implementation is authorized.

## Standing direction

- The owner chooses whether to resume the architecture critique interview; do not resume it
  automatically. Accepted decisions are in the [decision record](docs/architecture/decisions.md#product-and-architecture-decisions).
- The owner deferred preview artifact preservation, recovery or forward-fix rehearsal, scoped
  permission and teardown verification, and the browser visual check; revisit only when the owner
  raises them. The [preview record](docs/Verification.md#synthetic-preview-tracer) retains the
  point-in-time checks.
- Deployed AWS operations remain user-operated by default under [AGENTS.md](AGENTS.md).

## Reference

The [first-release spec](specs/001-first-release/spec.md) and relevant
[architecture contracts](docs/Architecture.md) are authoritative for accepted product
and technical direction. Local and synthetic checks are recorded in [Verification.md](docs/Verification.md).
