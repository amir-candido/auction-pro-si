# Auction HTTP interface

The local API implements this contract. Authentication uses the staff Cognito access token;
PostgreSQL checks current staff access on each protected operation. Public reads use the restricted
public role and expose published auctions only. [Database publication rules](../../db-reference/publication-contract.md)
are authoritative for lifecycle, locks, authorization and audit. The TypeScript wire types are in
[contracts/auctions.ts](../../../../contracts/auctions.ts). Types describe JSON; they do not validate
responses received over the network.

## Featured image

Saved auctions may have one optional featured image. Active staff can replace or remove it;
each change checks the auction version and records its actor and image keys in publication audit.
The staff editor lets users select or remove an image along with other edits, then saves the auction
before sending the image change. If the image request fails, the editor retains the selection and
reports that the auction was saved separately. PNG, JPEG and WebP files up to 2 MiB
are accepted; the API validates the declared type and file signature. Draft images are visible
only through the authenticated staff route. Public reads use the published-auction RLS policy.

Set `AUCTION_IMAGE_DIRECTORY` to a persistent local directory to enable local image storage. The
synthetic browser harness uses `tmp/browser-images/<database-name>`. Without a configured store
image writes return 503. This filesystem
adapter is for local development, not a production storage design. The storage interface supports
an S3 adapter, but that adapter and migration between stores remain future work.

`PUT /staff/auctions/:id/featured-image` takes `{ "version": 1, "image": "data:image/png;base64,..." }`;
`DELETE` takes `{ "version": 1 }`. Each returns the new version. Authenticated staff can `GET`
that path; `GET /auctions/:id/featured-image` serves only a published auction's image. A missing
image returns 404. Responses use `no-store` and `nosniff`.

The API stores a new file before committing its database reference. It removes replaced files only
after a confirmed commit and removes a new file on a definite version or authorization rejection.
An uncertain or unexpected database failure, failed cleanup or interrupted process can leave an unreferenced
file; storage reconciliation is a follow-up before production. Deleted draft cleanup is best effort.

| Operation                          | Request                         | Success                                                |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `GET /auctions`                    | Public                          | 200, array of public auctions                          |
| `GET /auctions/:id`                | Public                          | 200, public auction; 404 for invalid or unavailable ID |
| `GET /staff/auctions`              | Staff                           | 200, array of staff auctions                           |
| `POST /staff/auctions`             | Staff, full details and version 0 | 201, `{ "id": "uuid", "version": 1 }` |
| `PUT /staff/auctions/:id`          | Staff, full details and version | 200, `{ "version": 1 }`                                |
| `DELETE /staff/auctions/:id`       | Staff, `{ "version": 1 }` for a never-published draft; deletes its lots, photos, registrations and related audit history | 200, `{ "deleted": true }` |
| `POST /staff/auctions/:id/publish` | Staff, `{ "version": 1 }`       | 200, `{ "version": 2 }`                                |

A save requires these keys, with all existing editable properties present even for incomplete drafts:

```json
{
  "version": 0,
  "sellerId": null,
  "title": "Synthetic auction",
  "description": "A synthetic collection",
  "startsAt": "2099-01-01T12:00:00Z",
  "closesAt": "2099-01-02T12:00:00Z",
  "collectionLocation": "Synthetic hall",
  "collectionInstructions": "Collect on Monday",
  "timeZone": "America/Edmonton",
  "terms": "Synthetic terms",
  "buyerPremiumPercent": "10.25",
  "depositRequired": false,
  "depositAmountCents": null,
  "defaultOpeningBidCents": "1000",
  "defaultBidIncrementCents": "100"
}
```

For the first save, POST these details with version 0. Creation and saving run in one transaction;
a rejected save leaves no draft. The staff screen opens a local form until Save draft is selected.
The POST may include `currency`, a supported three-letter currency with two decimal places. When
provided, it becomes the auction currency at creation; when omitted, the database captures the
current business default for compatibility. Saved-auction PUT requests do not accept currency,
and later changes to business settings do not alter saved auctions. In the editor, changing the
unsaved currency clears entered deposit, opening-bid and increment amounts; no conversion occurs.

New auctions require `defaultOpeningBidCents` and `defaultBidIncrementCents`: nonnegative and
positive integer strings respectively, in currency hundredths. Existing auctions may retain null
defaults, but cannot add lots until both are set. Defaults are set together and cannot be cleared.
New draft lot forms start with the saved defaults, which staff may override before saving;
later default changes do not alter existing lots.

`sellerId` is a seller UUID or null. On a draft, it selects or clears the seller. A draft can be saved without a seller,
but publishing requires one. Published seller changes return 409. Existing published auctions
without a seller remain editable, while assigning a seller to them remains deferred. Seller changes
are audited in the same transaction as the save. The public projection excludes the seller ID.

The path supplies the auction ID. `version` is a non-negative PostgreSQL integer and is checked
under the database lock. Missing or unknown properties, wrong JSON types and invalid wire formats
are rejected. Existing auction details can be `null`, including bid defaults for legacy auctions.
Empty strings for string fields normalize to null.
`startsAt` and `closesAt` require an explicit `Z` or numeric offset; database timestamp parsing validates the
actual value. `timeZone` is a named time zone, validated for publication and published edits.
When both timestamps are supplied, the close must be later than the start. The additional fields
are optional for existing auctions and publication. The closing value is display data in this slice;
it does not yet implement bidding, soft close or lot closing.
Staff auction responses also include nullable `softCloseWindowSeconds`,
`softCloseDurationSeconds` and `softCloseCap` strings. New forms copy these from settings;
subsequent settings changes do not affect saved auctions. Saves may include all three fields;
omitting all three preserves existing values for older clients. Window and duration must both be
positive integer strings, with duration at least the window; the cap is a positive integer string
or null for unlimited. All three may be null. Changes are audited. Once a published auction's
start time has passed, its closing rules and start time cannot be changed through ordinary saves.
These values are configuration only: the bid and close engines do not yet enforce or publish them.
Staff responses include `closingType` (`hard`, `soft` or null) and `closingScope` (`auction`,
`lot` or null). A null type is an unspecified existing configuration. Explicit soft close uses
one of the two scopes; hard close has null scope and null soft-close fields. Saves supplying the
new fields must supply both alongside all three soft-close fields. Omitting both new fields
preserves the saved type and scope, subject to the database's complete-configuration constraint.
Mode and scope changes are attributed and audited and are locked after a published auction opens.
Existing rows retain their previous values and have unspecified type and scope on upgrade.
Staff settings expose a `defaultClosingType` of `hard` or `soft`; new editor forms copy it,
and a confirmed reset fetches the current default. The settings PUT uses full replacement and
requires this field; coordinate independently deployed settings clients before rollout.
The staff editor can fetch the current business defaults and, after confirmation, replace the
closing fields in the form. The replacement remains an unsaved edit until the auction is saved;
if defaults cannot be loaded, existing edits remain in place.
Premium is a non-negative decimal string with up to four fractional digits; the database applies
publication range rules. Amount is a signed base-10 integer string in PostgreSQL bigint range;
the database applies deposit consistency and positive-amount rules when required. Values are
strings to preserve numeric precision. No implicit monetary conversion occurs; the unit is the auction currency’s hundredth.

Staff responses contain `id`, `status`, `version`, `currency`, `sellerId` and all thirteen existing editable properties. Draft creation captures the current settings currency; existing auctions retain their currency. `status` is
`draft` or `published`. Public responses contain `id`, `title`, `startsAt`, `timeZone`, `terms`,
`termsVersion`, `currency`, `buyerPremiumPercent`, `depositRequired`, `depositAmountCents` and
`publishedAt`. Public responses also contain `description`, `closesAt`, `collectionLocation` and
`collectionInstructions`, each nullable. `depositAmountCents` may also be null. Currency is the auction’s stored three-letter code. PostgreSQL numeric responses preserve their stored scale (currently four fractional digits
for premium); bigint values are decimal strings. Timestamp responses are UTC ISO strings with
millisecond precision as serialized by Node.js. Response consumers should ignore fields added in
future rather than submitting response objects as save requests.

Auction `description` remains a nullable string. Existing strings are plain text. Formatted
descriptions use the `auctionpro-rich-v1:` prefix followed by a JSON object containing Quill
`ops`: text inserts and the supported bold, italic, underline, heading, list and HTTP(S) or
mailto link attributes. The API rejects invalid marked documents and unsupported embeds. Public
consumers must validate marked descriptions and render text as text rather than trust HTML.

Malformed JSON returns 400. Invalid publication request fields and database publication details return 400
with code `invalid_publication_details`; authentication failures 401;
inactive or unmapped staff 403; stale version, unavailable auction or an invalid publish state 409;
and unexpected operation failures 503. The 409 intentionally does not distinguish these cases.
JSON body size is limited to 64 KB. Database error details and submitted content are not returned.
For a conflict, staff reload the list and reselect the auction before editing again.

Deleting a current draft permanently removes its lots, photos, registrations, and related auction
and lot audit history as an owner-approved exception. A stale, published, or missing auction, or
one with other related records that prevent deletion, returns 409 and leaves the records intact.
Image files are removed after commit on a best-effort basis. The staff UI requests confirmation
before deletion.

The full-replacement request requires `sellerId` as well as all editable properties; send null for
an unassigned seller. Coordinate independently deployed consumers before deployment. The earlier
response projection and full-replacement request also changed previously exposed behavior: the old
staff response included database column names, and old saves accepted missing and unknown fields.
Update any independently deployed consumers before deployment. The checked-in staff client uses the
new request shape. [HTTP and database tests](../../tests/staff-access.test.ts) exercise the journey,
contract, authorization, lifecycle and audit. See the [verification record](../../../../docs/Verification.md#publication-api-contract)
for results and limits.
