Publication is a vertical capability spread across the staff application, API and PostgreSQL. The files are not all in one directory, but each has a distinct job:

- The staff application owns the editing experience and immediate feedback.
- The API owns HTTP requests, token verification, request parsing and response mapping.
- PostgreSQL owns the authoritative publication decision, current staff access, concurrency control and audit.
- The bidder application reads the public result.

This walkthrough describes the current working tree. Publication has local implementation and synthetic verification; it is not a claim of release readiness.

┌──────────────────────────────────┐
│ Staff screen                     │
│ Publication                      │
│                                  ├─────┐
└──────────────────────────────────┘     │
                                         │
                                         │
┌──────────────────────────────────┐     │
│ Publication client               │     │
│                                  ├◄────┘
│                                  ├───────┐
└──────────────────────────────────┘       │
                                           │
                                           │
┌──────────────────────────────────┐       │
│ Staff session                    │       │
│ authenticated request            │       │
│                                  ├◄──────┘
│                                  ├─────────┐
└──────────────────────────────────┘         │
                                             │
                                             │
┌──────────────────────────────────┐         │
│ Express publication routes       │         │
│                                  ├◄────────┘
│                                  ├───────────┐
└──────────────────────────────────┘           │
                                               │
                                               │
┌──────────────────────────────────┐           │
│ Verify Cognito access token      │           │
│                                  ├◄──────────┘
│                                  ├─────────────┐
└──────────────────────────────────┘             │
                                                 │
                                                 │
┌──────────────────────────────────┐             │
│ Identity-scoped transaction      │             │
│                                  ├◄────────────┘
│                                  ├───────────────┐
└──────────────────────────────────┘               │
                                                   │
                                                   │
┌──────────────────────────────────┐               │
│ Publication database calls       │               │
│                                  ├◄──────────────┘
│                                  ├─────────────────┐
└──────────────────────────────────┘                 │
                                                     │
                                                     │
┌──────────────────────────────────┐                 │
│ PostgreSQL                       │                 │
│ permissions, locks, rules, audit │                 │
│                                  ├◄────────────────┘
│                                  ├◄──────────────────────┐
└──────────────────────────────────┘                       │
                                                           │
                                                           │
┌──────────────────────────────────┐                       │
│ Bidder published-auctions screen │                       │
│                                  ├───────────────────┐   │
└──────────────────────────────────┘                   │   │
                                                       │   │
                                                       │   │
┌──────────────────────────────────┐                   │   │
│ Public auction routes            │                   │   │
│                                  ├◄──────────────────┘   │
│                                  ├─────────────────────┐ │
└──────────────────────────────────┘                     │ │
                                                         │ │
                                                         │ │
┌──────────────────────────────────┐                     │ │
│ Public database queries          │                     │ │
│                                  ├◄────────────────────┘ │
│                                  ├───────────────────────┘
└──────────────────────────────────┘

## 1. Where the code lives

The main publication files are:

| Location | Responsibility |
|---|---|
| contracts/publication.ts (contracts/publication.ts:1) | Shared TypeScript descriptions of the staff, public and request JSON shapes. |
| publication.tsx (apps/staff-web/src/publication.tsx:31) | Staff list and editor workflow: local state, save, publish, delete, messages and navigation protection. |
| auction-list.tsx (apps/staff-web/src/auction-list.tsx:14) | Searchable staff auction table and selection. |
| publication-client.ts (apps/staff-web/src/publication/publication-client.ts:13) | Named staff HTTP operations and publication-specific error messages. |
| publication-validation.ts (apps/staff-web/src/publication/publication-validation.ts:3) | Immediate guidance about missing publication details. |
| publication-workflow.ts (apps/staff-web/src/publication/publication-workflow.ts:1) | Distinguishes a failed write from a successful write followed by a failed refresh. |
| auction-date-picker.tsx (apps/staff-web/src/publication/auction-date-picker.tsx:5) and auction-datetime.ts (apps/staff-web/src/publication/auction-datetime.ts:1) | Date-time input and conversion using the auction’s named time zone. |
| staff-session.ts (apps/staff-web/src/staff-session.ts:1) | Shared staff sign-in and authenticated requests. |
| publication/routes.ts (apps/api/src/publication/routes.ts:18) | Express endpoints, authentication setup, transaction invocation and HTTP responses. |
| publication/contract.ts (apps/api/src/publication/contract.ts:1) | Runtime parsing of incoming publication requests. |
| publication/queries.ts (apps/api/src/publication/queries.ts:1) | SQL reads and calls to publication database functions. |
| published.tsx (apps/bidder-web/src/ui/published.tsx:5) | Public list and detail display. |
| publication database contract (apps/api/db-reference/publication-contract.md:1) | Documents database operations, lifecycle rules, privileges and verification. |

Database behavior is introduced and changed through ordered migrations, including 003_publication.sql (apps/api/migrations/003_publication.sql:1), 005_auction_details.sql (apps/api/migrations/005_auction_details.sql:1), 009_auction_currency.sql (apps/api/migrations/009_auction_currency.sql:1) and 012_delete_draft.sql (apps/api/migrations/012_delete_draft.sql:1). Later migrations can replace functions introduced in earlier ones, so an early migration alone is not necessarily the current implementation.

## 2. Starting the staff application

The staff application has an entry-point decision in main.tsx (apps/staff-web/src/main.tsx:1). Staff URLs and /publication load the connected staff application; the root can also load it when configured. Otherwise, the root currently loads the prototype.

staff-entry.tsx (apps/staff-web/src/staff-entry.tsx:1) installs React Router and renders StaffApp. StaffApp (apps/staff-web/src/staff-app.tsx:24) manages whether the user is starting sign-in, signed out or signed in. Once signed in, it selects either Settings or Publication.

The architectural distinction is that Publication receives an authenticated request function. It does not receive a token or implement the sign-in protocol itself.

The staff session (apps/staff-web/src/staff-session.ts:24) manages Cognito sign-in and keeps the access token in memory. Its request function attaches the token, adds the /api prefix and handles session expiry. This shared module serves staff features; publication-specific HTTP behavior sits in the publication client.

## 3. Loading the auction list

When Publication mounts, it calls its load() function:

Publication.load()
  → publicationClient.listAuctions()
  → staffSession.request("/staff/auctions")
  → GET /api/staff/auctions

The React screen keeps loading, loaded and failed states, along with the returned auctions. AuctionList (apps/staff-web/src/auction-list.tsx:14) receives the list and handles its local search text. Selecting a row passes the selected auction back to the parent editor.

On the API side:

1. app.ts (apps/api/src/app.ts:11) checks the trusted host and mounts the publication router.
2. The publication router applies JSON parsing and authentication (apps/api/src/auth/authenticate.ts:10) to staff auction routes.
3. Authentication verifies the Cognito access token and stores the verified subject for the request.
4. The route’s shared operation wrapper opens an identity-scoped transaction (apps/api/src/db/identity-transaction.ts:5).
5. listStaff (apps/api/src/publication/queries.ts:19) checks the current staff mapping and reads auctions through the staff database role.

A valid token establishes who made the request. PostgreSQL determines whether that identity currently has staff access.

One implementation detail: the publication route wrapper currently uses a write-mode transaction even for the staff list read. That is the code’s current shape; it should not be mistaken for a general requirement that reads must use write transactions.

## 4. Creating and saving a draft

Clicking Create auction first creates an unsaved React object. It has an empty ID, version 0, draft status and empty or null details. No database row is created at that point.

When staff choose Save draft, publication.tsx (apps/staff-web/src/publication.tsx:131) constructs a SaveAuctionRequest. It deliberately selects editable fields and the version rather than submitting the entire StaffAuction object. For example, the staff response contains id, status and currency, but those are not all editable request fields.

For a new form, the path is:

Save draft
  → publicationClient.createWithDetails(details)
  → POST /staff/auctions
  → parseSave(request body)
  → create_draft()
  → save_draft(id, version 0, details)
  → commit
  → { id, version }

The route creates and saves within one identity-scoped transaction. If saving fails, the transaction does not leave behind a newly created empty draft. The older empty-create API remains available, but the connected staff form uses the create-with-details operation.

For an existing auction, the client instead sends:

PUT /staff/auctions/:id

The request contains the full editable shape and the version staff last loaded. The server parses it and calls save_draft. Despite the database function’s name, it currently saves both drafts and permitted edits to published auctions.

### What the parser does

parseSave (apps/api/src/publication/contract.ts:38) checks the incoming JSON at runtime. Among other things, it requires the expected keys and types, validates the version, requires explicit offsets on supplied timestamps, and checks the format and range of precision-sensitive values.

The shared TypeScript type helps developers construct the request. It cannot guarantee that an arbitrary HTTP caller actually sends that shape, which is why the runtime parser exists.

Money-related values are represented as strings in the wire contract. This avoids relying on JavaScript floating-point numbers for those values. PostgreSQL applies the applicable business rules and constraints.

### What PostgreSQL does

The database function resolves and locks the active staff actor, locks the auction, checks its version and applies the update. It also writes an audit event in the same transaction. For a published auction, it validates required publication details and records prior terms when terms change.

The version check protects against overwriting a newer edit. If two staff members load the same version and one saves first, the other’s stale save receives a conflict.

This is a useful example of the code architecture: the API checks “is this a well-formed request?”, while the database decides “can this current staff member make this change to this current auction?”

## 5. Publishing a saved draft

The publish path is similar but has a different decision:

Publish
  → publicationProblems(draft)
  → POST /staff/auctions/:id/publish { version }
  → authenticate and open identity transaction
  → parse version
  → publish_draft(id, version)
  → database locks, validates, publishes and audits
  → commit and refresh list

Before calling the API, publicationProblems (apps/staff-web/src/publication/publication-validation.ts:3) gives staff immediate feedback about missing or invalid information, such as title, terms, start time, time zone, premium and deposit requirement.

That check improves the editing experience. It is guidance, not the final publication decision. PostgreSQL checks the authoritative data and rules again, including the version and whether the start is still in the future.

In publish_draft (apps/api/migrations/003_publication.sql:103), PostgreSQL locks the auction row before making the decision. It then changes the status to published, initializes the terms version, records the publication time and inserts an audit event in the transaction.

Checking the time after acquiring the lock matters: a request can wait behind another transaction, and the publication decision must use the time when it can actually proceed.

## 6. What happens after a write

A successful write is followed by an auction-list refresh. writeThenRefresh (apps/staff-web/src/publication/publication-workflow.ts:1) separates these two results:

- If the write fails, the refresh is not attempted and the screen reports the write failure.
- If the write succeeds and the refresh succeeds, the screen uses the refreshed list.
- If the write succeeds but the refresh fails, the screen tells staff the action succeeded but the list could not be refreshed.

That distinction is small but architecturally valuable: a failed follow-up read should not be presented as though a committed write failed.

The screen also tracks a busy state to prevent overlapping actions and a conflict state for stale versions. The publication client maps a 409 to an instruction to reload and reselect rather than claiming a specific cause.

## 7. Deleting a draft

The staff screen requires confirmation before deleting a saved draft. It sends the auction ID and current version:

DELETE /staff/auctions/:id
{ "version": ... }

The database function in 012_delete_draft.sql (apps/api/migrations/012_delete_draft.sql:10) checks the current staff actor, locks the auction and checks that it is still a never-published draft with the expected version. It deletes the draft and its publication audit history together. Foreign-key protection prevents deleting related records.

This audit deletion is an explicit, narrow owner-approved exception for never-published drafts. It is not the general audit-retention rule for published auctions.

## 8. How public reads work

The bidder-facing published screen (apps/bidder-web/src/ui/published.tsx:5) makes one of two requests:

GET /api/auctions
GET /api/auctions/:id

These routes do not use the staff session. The API uses a separate public database pool and public queries (apps/api/src/publication/queries.ts:8) with an explicit projection of public fields.

The database role has column-limited access, and an RLS policy exposes published auction rows. The individual route returns 404 for an invalid or unavailable ID.

This is defense at more than one level: the query chooses the public response fields, and the database role and RLS restrict what the public path can read. Draft visibility does not depend solely on the React screen hiding drafts.

The public page currently shows auction details and a placeholder for lots. The stored closing time is display data in this slice; it is not yet connected to bidding or lot closing.

## 9. Error and security responsibilities

The publication router translates outcomes into HTTP responses. The documented contract is in the publication HTTP README (apps/api/src/publication/README.md:1):

| Situation | Response |
|---|---|
| Invalid request or publication details | 400 |
| Invalid or missing authentication | 401 |
| Inactive or unmapped staff | 403 |
| Stale version, unavailable auction or invalid publication state | 409 |
| Unexpected operation failure | 503 |

The shared identity transaction (apps/api/src/db/identity-transaction.ts:5) obtains a database connection, checks for leftover identity context, starts a transaction and sets the verified provider, pool and subject locally for that transaction. On an error it discards the connection rather than returning uncertain connection state to the pool.

The database publication functions use restricted execution grants and forced RLS. The design keeps runtime roles from owning protected tables or directly changing auction and audit data. The database contract (apps/api/db-reference/publication-contract.md:1) describes those privileges and lifecycle rules in more detail.

## 10. How the tests follow the architecture

The tests exercise several meaningful interfaces:

- publication-client.test.ts (apps/staff-web/tests/publication-client.test.ts:1) checks the HTTP operations and request shapes produced by the client.
- publication-validation.test.ts (apps/staff-web/tests/publication-validation.test.ts:1) checks immediate publication guidance.
- publication-workflow.test.ts (apps/staff-web/tests/publication-workflow.test.ts:1) checks the distinction between a write failure and a refresh failure.
- auction-datetime.test.ts (apps/staff-web/tests/auction-datetime.test.ts:1) checks named-zone and daylight-saving conversion behavior.
- staff-access.test.ts (apps/api/tests/staff-access.test.ts:1) includes HTTP, database, authorization and concurrency scenarios, including stale publication, audit failure, account suspension and locking.

Those links show the test coverage present in the tree; I did not run the tests as part of this walkthrough. The handoff records that synthetic browser verification remains outstanding for several recent staff changes.

## 11. Architectural assessment

Publication is a good example of AuctionPro’s intended approach: it has feature-specific modules, shared mechanisms where multiple capabilities need them, and a database interface named for real operations such as creating, saving and publishing an auction. There is no generic repository layer between the routes and the database functions.

There are also useful places to watch as it grows:

- publication.tsx (apps/staff-web/src/publication.tsx:31) still owns substantial screen and workflow behavior. The existing date picker, list, client and validation modules have already extracted identifiable responsibilities. Further splitting should follow a concrete comprehension or reuse need.
- The public response fields appear in both the shared type and SQL projection. The HTTP tests are important because TypeScript does not prove that PostgreSQL returned the claimed JSON shape.
- The API and UI both perform some validation, but for different purposes: useful immediate guidance at the UI and enforcement at the trusted interfaces. We should reduce accidental repetition while preserving those responsibilities.
- The database function name save_draft now covers published-auction edits too. Its documented interface explains that history, but the name can surprise a reader.

The next practical improvement remains the settings contract slice we discussed; no publication refactor is necessary simply to make its folders match a template. Proposed commit message if we later make a documentation-only improvement: Document the publication request flow.