# Publication HTTP interface

The local API implements this contract. Authentication uses the staff Cognito access token;
PostgreSQL checks current staff access on each protected operation. Public reads use the restricted
public role and expose published auctions only. [Database publication rules](../../db-reference/publication-contract.md)
are authoritative for lifecycle, locks, authorization and audit. The TypeScript wire types are in
[contracts/publication.ts](../../../../contracts/publication.ts). Types describe JSON; they do not validate
responses received over the network.

| Operation                          | Request                         | Success                                                |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `GET /auctions`                    | Public                          | 200, array of public auctions                          |
| `GET /auctions/:id`                | Public                          | 200, public auction; 404 for invalid or unavailable ID |
| `GET /staff/auctions`              | Staff                           | 200, array of staff auctions                           |
| `POST /staff/auctions`             | Staff                           | 201, `{ "id": "uuid" }`                                |
| `PUT /staff/auctions/:id`          | Staff, full details and version | 200, `{ "version": 1 }`                                |
| `POST /staff/auctions/:id/publish` | Staff, `{ "version": 1 }`       | 200, `{ "version": 2 }`                                |

A save requires exactly these keys, with all editable properties present even for incomplete drafts:

```json
{
  "version": 0,
  "title": "Synthetic auction",
  "startsAt": "2099-01-01T12:00:00Z",
  "timeZone": "America/Edmonton",
  "terms": "Synthetic terms",
  "buyerPremiumPercent": "10.25",
  "depositRequired": false,
  "depositAmountCents": null
}
```

The path supplies the auction ID. `version` is a non-negative PostgreSQL integer and is checked
under the database lock. Missing or unknown properties, wrong JSON types and invalid wire formats
are rejected. The seven details accept `null`. Empty strings for string fields normalize to null.
`startsAt` requires an explicit `Z` or numeric offset; database timestamp parsing validates the
actual value. `timeZone` is a named time zone, validated for publication and published edits.
Premium is a non-negative decimal string with up to four fractional digits; the database applies
publication range rules. Amount is a signed base-10 integer string in PostgreSQL bigint range;
the database applies deposit consistency and positive-amount rules when required. Values are
strings to preserve numeric precision. No implicit monetary conversion occurs; the unit is CAD cents.

Staff responses contain `id`, `status`, `version` and the seven editable properties. `status` is
`draft` or `published`. Public responses contain `id`, `title`, `startsAt`, `timeZone`, `terms`,
`termsVersion`, `currency`, `buyerPremiumPercent`, `depositRequired`, `depositAmountCents` and
`publishedAt`. Public published details are complete; `depositAmountCents` may be null. Currency
is CAD. PostgreSQL numeric responses preserve their stored scale (currently four fractional digits
for premium); bigint values are decimal strings. Timestamp responses are UTC ISO strings with
millisecond precision as serialized by Node.js. Response consumers should ignore fields added in
future rather than submitting response objects as save requests.

Malformed JSON returns 400. Invalid publication request fields and database publication details return 400
with code `invalid_publication_details`; authentication failures 401;
inactive or unmapped staff 403; stale version, unavailable auction or an invalid publish state 409;
and unexpected operation failures 503. The 409 intentionally does not distinguish these cases.
JSON body size is limited to 64 KB. Database error details and submitted content are not returned.
For a conflict, staff reload the list and reselect the auction before editing again.

The response projection and full-replacement request change previously exposed behavior: the old
staff response included database column names, and old saves accepted missing and unknown fields.
Update any independently deployed consumers before deployment. The checked-in staff client uses the
new request shape. [HTTP and database tests](../../tests/staff-access.test.ts) exercise the journey,
contract, authorization, lifecycle and audit. See the [verification record](../../../../docs/evidence/publication-api-contract/verification.md)
for results and limits.
