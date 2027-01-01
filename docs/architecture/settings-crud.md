# Settings CRUD flows

This document describes the connected staff Settings page as implemented in the current working
tree. It is an implementation walkthrough, not a release acceptance or a new architecture decision.
The connected application is available at `/staff/auctions` and `/staff/settings`; the sign-in
callback is `/staff/auth/callback`. The sample-data prototype is separate.

The installation has one settings record. The Business, Auctions, Bidder Website and Bidder
Registrations tabs are views of that record. **Save settings** submits all fields across all tabs.

```mermaid
sequenceDiagram
    actor Staff
    participant UI as Settings page
    participant API as Settings API
    participant DB as PostgreSQL

    Staff->>UI: Open Settings
    UI->>API: GET /staff/settings
    API->>API: Verify staff access token
    API->>DB: Begin transaction and set identity
    DB->>DB: Check active staff account
    DB-->>API: Complete settings record
    API-->>UI: JSON settings
    Staff->>UI: Edit one or more tabs
    Staff->>UI: Save settings
    UI->>API: PUT all settings fields
    API->>API: Authenticate and validate
    API->>DB: Begin transaction and set identity
    DB->>DB: Check staff, lock row, save and audit
    DB-->>API: Saved settings
    API-->>UI: Complete saved record
    UI-->>Staff: Settings saved
```

## Data model

`auction_app.auctioneer_settings` contains the installation's single row. Its `singleton` primary
key is constrained to `true`. The tabs group these values:

| Tab | Stored values |
| --- | --- |
| Business | Business name, tagline, legal name, contact details, address and pickup instructions. |
| Auctions | Time zone, currency, buyer's premium, terms, deposit and amount, bid increment, soft-close defaults and collection location. |
| Bidder Website | Colors, announcement, catalogue order, home-page content and image, about and footer text, and links. |
| Bidder Registrations | Standard registration instructions. |

`auction_app.auctioneer_settings_audit` stores the actor, time and previous settings for each
successful save. A previous snapshot includes the home-page image if one was saved. API values are
strings; optional text is generally an empty string. JSON names use camel case, while database
columns use snake case, for example `homeHeading` and `home_heading`.

**Code:** [SettingsData fields](../../apps/staff-web/src/settings.tsx#L19),
[settings and audit table creation](../../apps/api/migrations/006_auctioneer_settings.sql#L1),
and [website columns](../../apps/api/migrations/011_bidder_website_settings.sql#L1).

## Create

There is no Create settings button or `POST /staff/settings` operation. The initial settings
migration creates the table and inserts its singleton row. Later migrations add fields and defaults
for existing rows. For example, website colors and catalogue order have initial values.

When staff first enter the business name and other details, Save normally updates that initial row.
The database save function uses `INSERT ... ON CONFLICT ... DO UPDATE`, so it can insert the row
if it is absent. See the [initial migration](../../apps/api/migrations/006_auctioneer_settings.sql)
and the [current function definitions](../../apps/api/migrations/011_bidder_website_settings.sql).
The [migration runner](../../apps/api/src/db/migrate.ts) applies these migrations in order; the
[save function](../../apps/api/migrations/011_bidder_website_settings.sql#L29) contains the upsert.

## Read

1. Opening Settings causes the React component to call `request('/staff/settings')`.
2. The staff session adds the bearer access token and requests `/api/staff/settings`. In local
   development, Vite forwards `/api` to the API and removes that prefix.
3. The API verifies the access token's signature, issuer, client ID, token use and timing, and
   extracts its subject.
4. The API obtains a database connection, starts a transaction and sets the verified provider,
   pool and subject in transaction-local PostgreSQL context.
5. `read_auctioneer_settings()` calls `lock_staff_actor()`. PostgreSQL maps the identity to an
   account and checks that it is active and is a staff account.
6. The function returns the complete record as JSON. The UI keeps a saved copy and an editable
   copy of those values.

The settings and audit tables have forced row-level security. The restricted staff runtime role
uses the granted settings functions rather than direct table access. If loading fails, the screen
shows “Settings could not be loaded.” Missing or invalid authentication receives HTTP `401`; a
valid identity that is not active staff receives `403`.

Relevant code: [Settings component](../../apps/staff-web/src/settings.tsx),
[staff session](../../apps/staff-web/src/staff-session.ts),
[authentication](../../apps/api/src/auth/authenticate.ts),
[identity transaction](../../apps/api/src/db/identity-transaction.ts), and
[settings routes](../../apps/api/src/settings/routes.ts).

To follow the read in execution order, open the
[component's load effect](../../apps/staff-web/src/settings.tsx#L65),
[request wrapper](../../apps/staff-web/src/staff-session.ts#L24),
[local proxy](../../apps/staff-web/vite.config.ts),
[token verification](../../apps/api/src/auth/authenticate.ts#L10),
[settings route](../../apps/api/src/settings/routes.ts#L45),
[transaction and identity context](../../apps/api/src/db/identity-transaction.ts#L5),
[database read function](../../apps/api/migrations/011_bidder_website_settings.sql#L19), and
[active-staff lookup](../../apps/api/migrations/003_publication.sql#L53).

## Update

For example, to change the Bidder Website announcement:

1. Typing updates the component's editable React state. It does not write to the database.
2. The component compares editable and saved state to identify unsaved changes and warns before
   leaving the page with changes.
3. Save sends `PUT /staff/settings` with the entire settings object, including all other tabs.
4. The API authenticates the request and validates its shape and values. It expects the exact set
   of known fields, each represented as a string.
5. The database function checks the current staff account, locks the settings row, captures its
   previous values and updates the row.
6. In the same transaction, it inserts an audit record. If the required audit write fails, the
   settings update fails too.
7. The API reads the settings again in the transaction and returns the saved record. The UI
   replaces its saved and editable copies with that response and shows “Settings saved.”

The database can adjust values. Changing currency clears the deposit amount and bid increment
defaults; it also clears a required-deposit default. The UI clears these values on selection too.
Existing auctions retain their currency. New auction forms start with the business default, which
staff may change before first save; older create requests without a currency use the current default.
See the [auction currency migration](../../apps/api/migrations/009_auction_currency.sql).

**Discard changes** restores the editable copy to the last loaded or saved values. It makes no API
request and does not change the database.

**Code:** [editing, dirty state and save request](../../apps/staff-web/src/settings.tsx#L75),
[route validation and save/read transaction](../../apps/api/src/settings/routes.ts#L45),
[database save and audit](../../apps/api/migrations/011_bidder_website_settings.sql#L29), and
[discard button](../../apps/staff-web/src/settings.tsx#L750).

### Validation

The whole object is validated on every save, so an invalid field on one tab can prevent saving a
change on another:

- Business name is required. Email and business website formats are checked when provided.
- Currency must be a supported two-decimal currency; PostgreSQL checks the time zone exists.
- Buyer's premium, deposit, increment and soft-close defaults must meet their respective rules.
- Website colors must be six-digit hex values; optional website links must start with HTTP or
  HTTPS; catalogue order must be one of the supported choices.
- A home-page image must be a PNG, JPEG or WebP data URL of at most 2 MiB when decoded, and must
  have an image description. The API checks its declared type and file signature.

The browser reads an image into a data URL and includes it in the same JSON object. The database
stores it in the settings row; there is no separate image upload endpoint in this slice.

**Code:** [API field and shape checks](../../apps/api/src/settings/routes.ts#L6),
[auction default validation](../../apps/api/src/settings/routes.ts#L116),
[currency validation](../../apps/api/src/settings/routes.ts#L138),
[website and image validation](../../apps/api/src/settings/routes.ts#L146), and
[browser image selection](../../apps/staff-web/src/settings.tsx#L610).

The UI displays the message returned for a `400` validation error. “Settings are out of date”
means the submitted field names or types did not match the API's expected shape. Different
frontend and API versions can cause it. This message is not a check for another staff member's
edits.

## Delete and clear

There is no UI action or endpoint to delete the entire settings record. Staff can clear optional
fields and save the full record. **Remove image** clears both image and description in editable
state; Save persists that removal. The prior image remains in the audit snapshot. Clearing values
is an update, not a SQL `DELETE`.

**Code:** [remove image control](../../apps/staff-web/src/settings.tsx#L645) and
[settings save function and prior-value audit](../../apps/api/migrations/011_bidder_website_settings.sql#L29).

## Current behavior and limits

- **All tabs save together.** Each save replaces the complete settings record.
- **No version or conflict check exists.** Two staff members can load the same settings, make
  different changes and save in sequence; the later full-record save can overwrite the earlier
  changes. The database row lock serializes writes but does not detect a stale submission.
- **Each successful save is audited.** The record contains the previous values, including when the
  submission is unchanged.
- **New auction defaults.** The editor loads saved settings and prefills the time zone, buyer's
  premium, terms, deposit, bid increment and collection location for new auctions. Staff can edit
  these values before saving; existing auctions retain their saved values. Currency is captured
  when the new auction is first saved. Soft-close defaults, bidder registration instructions and
  bidder website settings do not yet drive those workflows.
- **Local browser data is synthetic.** The browser database persists across harness restarts; see
  [local PostgreSQL](../local-postgres.md) for volume and backup details. Restart the harness after
  API or migration changes to load the updated code.
- Automated settings tests cover save and reload, validation, authorization, audit and rollback.
  Browser verification of the latest settings journey remains outstanding. See
  [settings tests](../../apps/api/tests/settings.test.ts) and the
  [local verification record](../evidence/auctioneer-settings/local-verification.md).
