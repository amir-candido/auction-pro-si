# Auction HTTP interface

The local API implements this contract. Authentication uses the staff Cognito access token;
PostgreSQL checks current staff access on each protected operation. Public reads use the restricted
public role and expose published auctions only. [Database publication rules](../../db-reference/publication-contract.md)
are authoritative for lifecycle, locks, authorization and audit. The TypeScript wire types are in
[contracts/auctions.ts](../../../../contracts/auctions.ts). Types describe JSON; they do not validate
responses received over the network.

| Operation                          | Request                         | Success                                                |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `GET /auctions`                    | Public                          | 200, array of public auctions                          |
| `GET /auctions/:id`                | Public                          | 200, public auction; 404 for invalid or unavailable ID |
| `GET /staff/auctions`              | Staff                           | 200, array of staff auctions                           |
| `POST /staff/auctions`             | Staff, full details and version 0 | 201, `{ "id": "uuid", "version": 1 }` |
| `PUT /staff/auctions/:id`          | Staff, full details and version | 200, `{ "version": 1 }`                                |
| `DELETE /staff/auctions/:id`       | Staff, `{ "version": 1 }` for a saved draft | 200, `{ "deleted": true }` |
| `POST /staff/auctions/:id/publish` | Staff, `{ "version": 1 }`       | 200, `{ "version": 2 }`                                |

A save requires these keys, with all existing editable properties present even for incomplete drafts;
`sellerId` is optional for compatibility with existing callers:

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

New auctions require `defaultOpeningBidCents` and `defaultBidIncrementCents`: nonnegative and
positive integer strings respectively, in currency hundredths. Existing auctions may retain null
defaults, but cannot add lots until both are set. Defaults are set together and cannot be cleared.
New draft lot forms start with the saved defaults, which staff may override before saving;
later default changes do not alter existing lots.

`sellerId` is a seller UUID or null. When omitted on an update, the saved seller is preserved;
when supplied on a draft, it selects or clears the seller. A draft can be saved without a seller,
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

Malformed JSON returns 400. Invalid publication request fields and database publication details return 400
with code `invalid_publication_details`; authentication failures 401;
inactive or unmapped staff 403; stale version, unavailable auction or an invalid publish state 409;
and unexpected operation failures 503. The 409 intentionally does not distinguish these cases.
JSON body size is limited to 64 KB. Database error details and submitted content are not returned.
For a conflict, staff reload the list and reselect the auction before editing again.

Deleting a current draft permanently removes it and its publication audit history as an
owner-approved exception. A stale, published, missing, or referenced auction returns 409; related
records are preserved. The staff UI requests confirmation before deletion.

The four additional fields change the full-replacement request; all consumers must send them, using
null when absent. Coordinate independently deployed consumers before deployment. The earlier
response projection and full-replacement request also changed previously exposed behavior: the old
staff response included database column names, and old saves accepted missing and unknown fields.
Update any independently deployed consumers before deployment. The checked-in staff client uses the
new request shape. [HTTP and database tests](../../tests/staff-access.test.ts) exercise the journey,
contract, authorization, lifecycle and audit. See the [verification record](../../../../docs/Verification.md#publication-api-contract)
for results and limits.
